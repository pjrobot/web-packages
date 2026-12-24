/**
 * What every stand-in provider shares as an OAuth server: a signing key made at start-up and
 * published as a JWK, ID tokens signed with it, the PKCE check, and reading the client's
 * credentials from a token request. Nothing here is any one provider's own.
 */
import { createHash, generateKeyPairSync, sign } from "node:crypto";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = "e2e-key";

/** The public half, as the providers publish theirs: put it in `{ keys: [JWK] }`. */
export const JWK = { ...publicKey.export({ format: "jwk" }), kid: KID, alg: "RS256", use: "sig" };

const base64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");

/** An RS256 ID token with these claims, issued now and good for an hour. */
export function idToken(claims: Record<string, unknown>): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", kid: KID, typ: "JWT" }));
  const payload = base64url(JSON.stringify({ iat: now, nbf: now, exp: now + 3600, ...claims }));
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), privateKey);
  return `${header}.${payload}.${base64url(signature)}`;
}

/** PKCE with S256: whether the verifier sent with the code hashes to the challenge sent before it. */
export function pkceMatches(verifier: string, challenge: string): boolean {
  return base64url(createHash("sha256").update(verifier).digest()) === challenge;
}

/** The client's id and secret, from the form or from basic auth: providers take either. */
export function clientOf(
  form: URLSearchParams,
  authorization: string | undefined,
): { id: string | null | undefined; secret: string | null | undefined } {
  const basic = /^Basic (.+)$/.exec(authorization ?? "")?.[1];
  if (basic) {
    const [id, secret] = Buffer.from(basic, "base64").toString().split(":").map(decodeURIComponent);
    return { id, secret };
  }
  return { id: form.get("client_id"), secret: form.get("client_secret") };
}
