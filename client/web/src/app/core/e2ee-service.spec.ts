import { describe, expect, it } from 'vitest';
import {
  base64ToBytes,
  computeSafetyNumber,
  decryptText,
  deriveConversationKey,
  encryptText,
  generateX25519KeyFromSeed,
} from './e2ee-service';

// Deterministic seeds matching client/mobile/test/e2ee_service_test.dart
const ALICE_SEED = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const BOB_SEED = Uint8Array.from({ length: 32 }, (_, i) => i + 33);
const FIXED_NONCE = Uint8Array.from({ length: 12 }, (_, i) => i + 10);
const CONV_ID = '11111111-1111-1111-1111-111111111111';
const MSG_ID = '22222222-2222-2222-2222-222222222222';

describe('E2EE crypto primitives', () => {
  it('round-trips encryption and decryption between Alice and Bob', async () => {
    const alice = await generateX25519KeyFromSeed(ALICE_SEED);
    const bob = await generateX25519KeyFromSeed(BOB_SEED);

    const aliceAes = await deriveConversationKey(alice.privateKey, bob.publicKeyB64, CONV_ID);
    const bobAes = await deriveConversationKey(bob.privateKey, alice.publicKeyB64, CONV_ID);

    const encrypted = await encryptText(aliceAes, CONV_ID, MSG_ID, 'Xin chào Veil!', FIXED_NONCE);
    const decrypted = await decryptText(bobAes, CONV_ID, MSG_ID, encrypted.ciphertext, encrypted.nonce);

    expect(decrypted).toBe('Xin chào Veil!');
    expect(base64ToBytes(encrypted.nonce).length).toBe(12);
  });

  it('rejects tampered AAD (wrong messageId or conversationId)', async () => {
    const alice = await generateX25519KeyFromSeed(ALICE_SEED);
    const bob = await generateX25519KeyFromSeed(BOB_SEED);

    const aliceAes = await deriveConversationKey(alice.privateKey, bob.publicKeyB64, CONV_ID);
    const bobAes = await deriveConversationKey(bob.privateKey, alice.publicKeyB64, CONV_ID);

    const encrypted = await encryptText(aliceAes, CONV_ID, MSG_ID, 'secret', FIXED_NONCE);
    await expect(
      decryptText(bobAes, CONV_ID, '33333333-3333-3333-3333-333333333333', encrypted.ciphertext, encrypted.nonce),
    ).rejects.toThrow();
  });

  it('produces symmetric safety numbers', async () => {
    const alice = await generateX25519KeyFromSeed(ALICE_SEED);
    const bob = await generateX25519KeyFromSeed(BOB_SEED);

    const ab = await computeSafetyNumber(alice.publicKeyB64, bob.publicKeyB64);
    const ba = await computeSafetyNumber(bob.publicKeyB64, alice.publicKeyB64);

    expect(ab).toBe(ba);
    expect(ab).toMatch(/^([0-9A-F]{4} ){7}[0-9A-F]{4}$/);
  });
});
