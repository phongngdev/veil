import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { firstValueFrom } from 'rxjs';

const HKDF_INFO = new TextEncoder().encode('veil-e2ee-v1');
const PKCS8_X25519_PREFIX = new Uint8Array([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20,
]);

export interface StoredE2eeKey {
  keyId: string | null;
  seedB64: string;
  publicKeyB64: string;
  fingerprint: string;
}

export interface PeerE2eeKeyView {
  id: string;
  userId: string;
  algorithm: string;
  publicKey: string;
  fingerprint: string;
  createdAt: string;
}

export interface EncryptedEnvelopePayload {
  encryptionVersion: 1;
  ciphertext: string;
  nonce: string;
  senderKeyId: string;
  recipientKeyId: string;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64.trim());
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return copy.buffer;
}

export async function importX25519PrivateKeyFromSeed(seed: Uint8Array): Promise<CryptoKey> {
  const pkcs8 = new Uint8Array(new ArrayBuffer(PKCS8_X25519_PREFIX.length + seed.length));
  pkcs8.set(PKCS8_X25519_PREFIX, 0);
  pkcs8.set(seed, PKCS8_X25519_PREFIX.length);
  return crypto.subtle.importKey('pkcs8', pkcs8, { name: 'X25519' }, true, ['deriveBits']);
}

export async function importX25519PublicKey(publicKeyB64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', base64ToBytes(publicKeyB64), { name: 'X25519' }, true, []);
}

export async function generateX25519KeyFromSeed(
  seed: Uint8Array,
): Promise<{ seedB64: string; publicKeyB64: string; privateKey: CryptoKey }> {
  const privateKey = await importX25519PrivateKeyFromSeed(seed);
  const jwk = await crypto.subtle.exportKey('jwk', privateKey);
  if (!jwk.x) {
    throw new Error('Could not derive X25519 public key.');
  }
  const base64 = jwk.x.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(jwk.x.length / 4) * 4, '=');
  return {
    seedB64: bytesToBase64(seed),
    publicKeyB64: base64,
    privateKey,
  };
}

export async function deriveConversationKey(
  privateKey: CryptoKey,
  peerPublicKeyB64: string,
  conversationId: string,
): Promise<CryptoKey> {
  const peerKey = await importX25519PublicKey(peerPublicKeyB64);
  const sharedBits = await crypto.subtle.deriveBits({ name: 'X25519', public: peerKey }, privateKey, 256);
  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(new TextEncoder().encode(conversationId)),
      info: toArrayBuffer(HKDF_INFO),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptText(
  aesKey: CryptoKey,
  conversationId: string,
  clientMessageId: string,
  plaintext: string,
  explicitNonce?: Uint8Array,
): Promise<{ ciphertext: string; nonce: string }> {
  const nonce = explicitNonce
    ? new Uint8Array(toArrayBuffer(explicitNonce))
    : crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const aad = toArrayBuffer(new TextEncoder().encode(`${conversationId}:${clientMessageId}`));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: aad },
    aesKey,
    toArrayBuffer(new TextEncoder().encode(plaintext)),
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    nonce: bytesToBase64(nonce),
  };
}

export async function decryptText(
  aesKey: CryptoKey,
  conversationId: string,
  clientMessageId: string,
  ciphertextB64: string,
  nonceB64: string,
): Promise<string> {
  const aad = toArrayBuffer(new TextEncoder().encode(`${conversationId}:${clientMessageId}`));
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(nonceB64), additionalData: aad },
    aesKey,
    base64ToBytes(ciphertextB64),
  );
  return new TextDecoder().decode(decrypted);
}

export async function computeSafetyNumber(pubA: string, pubB: string): Promise<string> {
  const [first, second] = [pubA.trim(), pubB.trim()].sort();
  const input = toArrayBuffer(new TextEncoder().encode(`${first}:${second}`));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  const groups: string[] = [];
  for (let i = 0; i < 16; i += 2) {
    groups.push(
      digest[i].toString(16).padStart(2, '0').toUpperCase() +
        digest[i + 1].toString(16).padStart(2, '0').toUpperCase(),
    );
  }
  return groups.join(' ');
}

@Service()
export class E2eeService {
  private readonly http = inject(HttpClient);
  private readonly peerCache = new Map<string, PeerE2eeKeyView>();

  private storageKey(userId: string): string {
    return `veil-e2ee-key:${userId}`;
  }

  private loadStored(userId: string): StoredE2eeKey | null {
    try {
      const raw = localStorage.getItem(this.storageKey(userId));
      if (!raw) return null;
      return JSON.parse(raw) as StoredE2eeKey;
    } catch {
      return null;
    }
  }

  private saveStored(userId: string, data: StoredE2eeKey): void {
    try {
      localStorage.setItem(this.storageKey(userId), JSON.stringify(data));
    } catch {
      // Ignore storage quota errors in restricted environments.
    }
  }

  async ensureRegistered(userId: string): Promise<StoredE2eeKey | null> {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null;
    let stored = this.loadStored(userId);
    if (!stored) {
      const seed = crypto.getRandomValues(new Uint8Array(32));
      const generated = await generateX25519KeyFromSeed(seed);
      stored = {
        keyId: null,
        seedB64: generated.seedB64,
        publicKeyB64: generated.publicKeyB64,
        fingerprint: '',
      };
      this.saveStored(userId, stored);
    }
    const registered = await firstValueFrom(
      this.http.put<PeerE2eeKeyView>('/api/v1/e2ee/keys', { publicKey: stored.publicKeyB64 }),
    );
    const updated: StoredE2eeKey = {
      ...stored,
      keyId: registered.id,
      fingerprint: registered.fingerprint,
    };
    this.saveStored(userId, updated);
    return updated;
  }

  async getPeerKey(peerUserId: string, forceRefresh = false): Promise<PeerE2eeKeyView> {
    if (!forceRefresh && this.peerCache.has(peerUserId)) {
      return this.peerCache.get(peerUserId)!;
    }
    const key = await firstValueFrom(
      this.http.get<PeerE2eeKeyView>(`/api/v1/e2ee/users/${encodeURIComponent(peerUserId)}/key`),
    );
    this.peerCache.set(peerUserId, key);
    return key;
  }

  async encryptForDirect(
    userId: string,
    conversationId: string,
    peerUserId: string,
    clientMessageId: string,
    plaintext: string,
  ): Promise<EncryptedEnvelopePayload> {
    const mine = (await this.ensureRegistered(userId)) ?? this.loadStored(userId);
    if (!mine?.keyId) {
      throw new Error('Encryption key is not registered.');
    }
    const peer = await this.getPeerKey(peerUserId);
    const privateKey = await importX25519PrivateKeyFromSeed(base64ToBytes(mine.seedB64));
    const aesKey = await deriveConversationKey(privateKey, peer.publicKey, conversationId);
    const { ciphertext, nonce } = await encryptText(aesKey, conversationId, clientMessageId, plaintext);
    return {
      encryptionVersion: 1,
      ciphertext,
      nonce,
      senderKeyId: mine.keyId,
      recipientKeyId: peer.id,
    };
  }

  async decryptEnvelope(
    userId: string,
    conversationId: string,
    peerUserId: string,
    clientMessageId: string,
    ciphertext: string,
    nonce: string,
    senderKeyId?: string | null,
    recipientKeyId?: string | null,
  ): Promise<string | null> {
    const mine = this.loadStored(userId);
    if (!mine?.keyId) return null;
    if (mine.keyId !== senderKeyId && mine.keyId !== recipientKeyId) return null;
    try {
      const peer = await this.getPeerKey(peerUserId);
      const privateKey = await importX25519PrivateKeyFromSeed(base64ToBytes(mine.seedB64));
      const aesKey = await deriveConversationKey(privateKey, peer.publicKey, conversationId);
      return await decryptText(aesKey, conversationId, clientMessageId, ciphertext, nonce);
    } catch {
      try {
        const refreshed = await this.getPeerKey(peerUserId, true);
        const privateKey = await importX25519PrivateKeyFromSeed(base64ToBytes(mine.seedB64));
        const aesKey = await deriveConversationKey(privateKey, refreshed.publicKey, conversationId);
        return await decryptText(aesKey, conversationId, clientMessageId, ciphertext, nonce);
      } catch {
        return null;
      }
    }
  }

  async safetyNumberFor(userId: string, peerUserId: string): Promise<string | null> {
    const mine = this.loadStored(userId) ?? (await this.ensureRegistered(userId));
    if (!mine) return null;
    try {
      const peer = await this.getPeerKey(peerUserId, true);
      return await computeSafetyNumber(mine.publicKeyB64, peer.publicKey);
    } catch {
      return null;
    }
  }
}
