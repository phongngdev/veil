import 'package:flutter_test/flutter_test.dart';
import 'package:veil/core/e2ee_service.dart';

void main() {
  // Deterministic seeds matching client/web/src/app/core/e2ee-service.spec.ts
  final aliceSeed = List<int>.generate(32, (i) => i + 1);
  final bobSeed = List<int>.generate(32, (i) => i + 33);
  final fixedNonce = List<int>.generate(12, (i) => i + 10);
  const convId = '11111111-1111-1111-1111-111111111111';
  const msgId = '22222222-2222-2222-2222-222222222222';

  test('round-trips encryption and decryption between Alice and Bob', () async {
    final alice = await generateX25519KeyFromSeed(aliceSeed);
    final bob = await generateX25519KeyFromSeed(bobSeed);

    final aliceAes = await deriveConversationKey(
      privateKeyPair: alice.keyPair,
      peerPublicKeyB64: bob.publicKeyB64,
      conversationId: convId,
    );
    final bobAes = await deriveConversationKey(
      privateKeyPair: bob.keyPair,
      peerPublicKeyB64: alice.publicKeyB64,
      conversationId: convId,
    );

    final encrypted = await encryptText(
      aesKey: aliceAes,
      conversationId: convId,
      clientMessageId: msgId,
      plaintext: 'Xin chào Veil!',
      explicitNonce: fixedNonce,
    );
    final decrypted = await decryptText(
      aesKey: bobAes,
      conversationId: convId,
      clientMessageId: msgId,
      ciphertextB64: encrypted.ciphertext,
      nonceB64: encrypted.nonce,
    );

    expect(decrypted, 'Xin chào Veil!');
  });

  test('rejects tampered AAD', () async {
    final alice = await generateX25519KeyFromSeed(aliceSeed);
    final bob = await generateX25519KeyFromSeed(bobSeed);

    final aliceAes = await deriveConversationKey(
      privateKeyPair: alice.keyPair,
      peerPublicKeyB64: bob.publicKeyB64,
      conversationId: convId,
    );
    final bobAes = await deriveConversationKey(
      privateKeyPair: bob.keyPair,
      peerPublicKeyB64: alice.publicKeyB64,
      conversationId: convId,
    );

    final encrypted = await encryptText(
      aesKey: aliceAes,
      conversationId: convId,
      clientMessageId: msgId,
      plaintext: 'secret',
      explicitNonce: fixedNonce,
    );

    expect(
      () => decryptText(
        aesKey: bobAes,
        conversationId: convId,
        clientMessageId: '33333333-3333-3333-3333-333333333333',
        ciphertextB64: encrypted.ciphertext,
        nonceB64: encrypted.nonce,
      ),
      throwsA(isA<Object>()),
    );
  });

  test('produces symmetric safety numbers', () async {
    final alice = await generateX25519KeyFromSeed(aliceSeed);
    final bob = await generateX25519KeyFromSeed(bobSeed);

    final ab = await computeSafetyNumber(alice.publicKeyB64, bob.publicKeyB64);
    final ba = await computeSafetyNumber(bob.publicKeyB64, alice.publicKeyB64);

    expect(ab, ba);
    expect(RegExp(r'^([0-9A-F]{4} ){7}[0-9A-F]{4}$').hasMatch(ab), isTrue);
  });
}
