const encoder = new TextEncoder();

export async function verifyTimelinesAiWebhookSecret(request, expectedSecret) {
  const suppliedSecret = request.headers.get("x-webhook-secret");
  if (!expectedSecret || !suppliedSecret) return false;

  const [expectedDigest, suppliedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(expectedSecret)),
    crypto.subtle.digest("SHA-256", encoder.encode(suppliedSecret)),
  ]);
  const expectedBytes = new Uint8Array(expectedDigest);
  const suppliedBytes = new Uint8Array(suppliedDigest);
  let difference = 0;
  for (let index = 0; index < expectedBytes.length; index++) {
    difference |= expectedBytes[index] ^ suppliedBytes[index];
  }
  return difference === 0;
}

export function hasSeenTimelinesAiMessage(messages, messageUid) {
  if (!Array.isArray(messages) || !messageUid) return false;
  return messages.some(message => String(message?.uid || "") === String(messageUid));
}
