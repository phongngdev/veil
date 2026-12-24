import 'dart:convert';
import 'dart:math';

import 'package:cryptography/cryptography.dart';

import 'secure_store.dart';
import 'veil_api_client.dart';

const List<int> _hkdfInfo = <int>[
  0x76, 0x65, 0x69, 0x6c, 0x2d, 0x65, 0x32, 0x65, 0x65, 0x2d, 0x76, 0x31,
]; // 'veil-e2ee-v1'

final _x25519 = X25519();
final _hkdf = Hkdf(hmac: Hmac.sha256(), outputLength: 32);
final _aesGcm = AesGcm.with256bits();
final _sha256 = Sha256();

class StoredE2eeKey {
  const StoredE2eeKey({
    this.keyId,
    required this.seedB64,
    required this.publicKeyB64,
    required this.fingerprint,
  });

  final String? keyId;
  final String seedB64;
  final String publicKeyB64;
  final String fingerprint;

  Map<String, dynamic> toJson() => {
    'keyId': keyId,
    'seedB64': seedB64,
    'publicKeyB64': publicKeyB64,
    'fingerprint': fingerprint,
  };

  factory StoredE2eeKey.fromJson(Map<String, dynamic> json) => StoredE2eeKey(
    keyId: json['keyId'] as String?,
    seedB64: json['seedB64'] as String,
    publicKeyB64: json['publicKeyB64'] as String,
    fingerprint: json['fingerprint'] as String? ?? '',
  );
}

class PeerE2eeKeyView {
  const PeerE2eeKeyView({
    required this.id,
    required this.userId,
    required this.publicKey,
    required this.fingerprint,
  });

  final String id;
  final String userId;
  final String publicKey;
  final String fingerprint;

  factory PeerE2eeKeyView.fromJson(Map<String, dynamic> json) =>
      PeerE2eeKeyView(
        id: json['id'] as String,
        userId: json['userId'] as String,
        publicKey: json['publicKey'] as String,
        fingerprint: json['fingerprint'] as String? ?? '',
      );
}

class EncryptedEnvelopePayload {
  const EncryptedEnvelopePayload({
    required this.ciphertext,
    required this.nonce,
    required this.senderKeyId,
    required this.recipientKeyId,
  });

  final String ciphertext;
  final String nonce;
  final String senderKeyId;
  final String recipientKeyId;

  Map<String, dynamic> toJson() => {
    'encryptionVersion': 1,
    'ciphertext': ciphertext,
    'nonce': nonce,
    'senderKeyId': senderKeyId,
    'recipientKeyId': recipientKeyId,
  };
}

Future<({String seedB64, String publicKeyB64, SimpleKeyPair keyPair})>
generateX25519KeyFromSeed(List<int> seed) async {
  final keyPair = await _x25519.newKeyPairFromSeed(seed);
  final pub = await keyPair.extractPublicKey();
  return (
    seedB64: base64Encode(seed),
    publicKeyB64: base64Encode(pub.bytes),
    keyPair: keyPair,
  );
}

Future<SecretKey> deriveConversationKey({
  required SimpleKeyPair privateKeyPair,
  required String peerPublicKeyB64,
  required String conversationId,
}) async {
  final peerPub = SimplePublicKey(
    base64Decode(peerPublicKeyB64.trim()),
    type: KeyPairType.x25519,
  );
  final sharedSecret = await _x25519.sharedSecretKey(
    keyPair: privateKeyPair,
    remotePublicKey: peerPub,
  );
  return _hkdf.deriveKey(
    secretKey: sharedSecret,
    nonce: utf8.encode(conversationId),
    info: _hkdfInfo,
  );
}

Future<({String ciphertext, String nonce})> encryptText({
  required SecretKey aesKey,
  required String conversationId,
  required String clientMessageId,
  required String plaintext,
  List<int>? explicitNonce,
}) async {
  final nonce = explicitNonce ?? _randomBytes(12);
  final aad = utf8.encode('$conversationId:$clientMessageId');
  final box = await _aesGcm.encrypt(
    utf8.encode(plaintext),
    secretKey: aesKey,
    nonce: nonce,
    aad: aad,
  );
  final combined = <int>[...box.cipherText, ...box.mac.bytes];
  return (ciphertext: base64Encode(combined), nonce: base64Encode(nonce));
}

Future<String> decryptText({
  required SecretKey aesKey,
  required String conversationId,
  required String clientMessageId,
  required String ciphertextB64,
  required String nonceB64,
}) async {
  final combined = base64Decode(ciphertextB64.trim());
  if (combined.length < 16) {
    throw const FormatException('Ciphertext too short.');
  }
  final cipherText = combined.sublist(0, combined.length - 16);
  final mac = Mac(combined.sublist(combined.length - 16));
  final box = SecretBox(
    cipherText,
    nonce: base64Decode(nonceB64.trim()),
    mac: mac,
  );
  final aad = utf8.encode('$conversationId:$clientMessageId');
  final plainBytes = await _aesGcm.decrypt(box, secretKey: aesKey, aad: aad);
  return utf8.decode(plainBytes);
}

Future<String> computeSafetyNumber(String pubA, String pubB) async {
  final pair = [pubA.trim(), pubB.trim()]..sort();
  final hash = await _sha256.hash(utf8.encode('${pair[0]}:${pair[1]}'));
  final groups = <String>[];
  for (var i = 0; i < 16; i += 2) {
    final hi = hash.bytes[i].toRadixString(16).padLeft(2, '0').toUpperCase();
    final lo = hash.bytes[i + 1].toRadixString(16).padLeft(2, '0').toUpperCase();
    groups.add('$hi$lo');
  }
  return groups.join(' ');
}

List<int> _randomBytes(int length) {
  final rng = Random.secure();
  return List<int>.generate(length, (_) => rng.nextInt(256));
}

class E2eeService {
  E2eeService({required this.store, required this.api});

  final KeyValueStore store;
  final VeilApiClient api;
  final Map<String, PeerE2eeKeyView> _peerCache = {};

  String _storageKey(String userId) => 'e2ee_key_$userId';

  Future<StoredE2eeKey?> _load(String userId) async {
    final raw = await store.read(_storageKey(userId));
    if (raw == null || raw.isEmpty) return null;
    try {
      return StoredE2eeKey.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      return null;
    }
  }

  Future<void> _save(String userId, StoredE2eeKey key) =>
      store.write(_storageKey(userId), jsonEncode(key.toJson()));

  Future<StoredE2eeKey> ensureRegistered(String userId) async {
    var stored = await _load(userId);
    if (stored == null) {
      final seed = _randomBytes(32);
      final generated = await generateX25519KeyFromSeed(seed);
      stored = StoredE2eeKey(
        seedB64: generated.seedB64,
        publicKeyB64: generated.publicKeyB64,
        fingerprint: '',
      );
      await _save(userId, stored);
    }
    final registered = await api.registerE2eeKey(stored.publicKeyB64);
    final updated = StoredE2eeKey(
      keyId: registered.id,
      seedB64: stored.seedB64,
      publicKeyB64: stored.publicKeyB64,
      fingerprint: registered.fingerprint,
    );
    await _save(userId, updated);
    return updated;
  }

  Future<PeerE2eeKeyView> getPeerKey(
    String peerUserId, {
    bool forceRefresh = false,
  }) async {
    if (!forceRefresh && _peerCache.containsKey(peerUserId)) {
      return _peerCache[peerUserId]!;
    }
    final key = await api.getPeerE2eeKey(peerUserId);
    _peerCache[peerUserId] = key;
    return key;
  }

  Future<EncryptedEnvelopePayload> encryptForDirect({
    required String userId,
    required String conversationId,
    required String peerUserId,
    required String clientMessageId,
    required String plaintext,
  }) async {
    final mine = await ensureRegistered(userId);
    final peer = await getPeerKey(peerUserId);
    final kp = await _x25519.newKeyPairFromSeed(base64Decode(mine.seedB64));
    final aes = await deriveConversationKey(
      privateKeyPair: kp,
      peerPublicKeyB64: peer.publicKey,
      conversationId: conversationId,
    );
    final encrypted = await encryptText(
      aesKey: aes,
      conversationId: conversationId,
      clientMessageId: clientMessageId,
      plaintext: plaintext,
    );
    return EncryptedEnvelopePayload(
      ciphertext: encrypted.ciphertext,
      nonce: encrypted.nonce,
      senderKeyId: mine.keyId!,
      recipientKeyId: peer.id,
    );
  }

  Future<String?> decryptEnvelope({
    required String userId,
    required String conversationId,
    required String peerUserId,
    required String clientMessageId,
    required String ciphertext,
    required String nonce,
    String? senderKeyId,
    String? recipientKeyId,
  }) async {
    final mine = await _load(userId);
    if (mine?.keyId == null) return null;
    if (mine!.keyId != senderKeyId && mine.keyId != recipientKeyId) {
      return null;
    }
    try {
      final peer = await getPeerKey(peerUserId);
      final kp = await _x25519.newKeyPairFromSeed(base64Decode(mine.seedB64));
      final aes = await deriveConversationKey(
        privateKeyPair: kp,
        peerPublicKeyB64: peer.publicKey,
        conversationId: conversationId,
      );
      return await decryptText(
        aesKey: aes,
        conversationId: conversationId,
        clientMessageId: clientMessageId,
        ciphertextB64: ciphertext,
        nonceB64: nonce,
      );
    } catch (_) {
      try {
        final refreshed = await getPeerKey(peerUserId, forceRefresh: true);
        final kp = await _x25519.newKeyPairFromSeed(base64Decode(mine.seedB64));
        final aes = await deriveConversationKey(
          privateKeyPair: kp,
          peerPublicKeyB64: refreshed.publicKey,
          conversationId: conversationId,
        );
        return await decryptText(
          aesKey: aes,
          conversationId: conversationId,
          clientMessageId: clientMessageId,
          ciphertextB64: ciphertext,
          nonceB64: nonce,
        );
      } catch (_) {
        return null;
      }
    }
  }

  Future<String?> safetyNumberFor(String userId, String peerUserId) async {
    final mine = await _load(userId) ?? await ensureRegistered(userId);
    try {
      final peer = await getPeerKey(peerUserId, forceRefresh: true);
      return await computeSafetyNumber(mine.publicKeyB64, peer.publicKey);
    } catch (_) {
      return null;
    }
  }
}
