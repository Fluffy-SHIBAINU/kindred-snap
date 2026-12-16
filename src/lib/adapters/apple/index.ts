import { Environment, SignedDataVerifier, VerificationException, VerificationStatus } from "@apple/app-store-server-library";

/** The iPhone app's bundle id (ios/KindredSnap, PRODUCT_BUNDLE_IDENTIFIER). A transaction for any other app is refused. */
export const APPLE_BUNDLE_ID = "dev.kindred.snap";
/** The one product: the $0.99 Fast Scan, a consumable. The app asks Apple for this id and the server accepts only it. */
export const APPLE_FAST_SCAN_PRODUCT = "dev.kindred.snap.fastscan";

/**
 * Apple Root CA - G3, from https://www.apple.com/certificateauthority/ (DER, base64). SHA-256 fingerprint
 * 63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79 (tests/applePay.test.ts
 * checks it). A public certificate, not a secret: every App Store signature chains to it.
 */
export const APPLE_ROOT_CA_G3 =
  "MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwSQXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcNMTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBSb290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtfTjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySrMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gAMGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM6BgD56KyKA==";

/** The two App Store environments Snap accepts. Xcode and LocalTesting data is not signed by Apple and is never accepted. */
export type AppleEnvironment = "Production" | "Sandbox";

/** What Snap reads from a transaction Apple signed. Never the app's own claim: every field here comes from the signature. */
export type AppleTransaction = {
  transactionId: string;
  productId: string;
  bundleId: string;
  environment: string;
  /** the purchase row id the app passed to Apple (lowercase), or null */
  appAccountToken: string | null;
  /** Apple refunded or revoked it (revocationDate set) */
  revoked: boolean;
  /** milliunits of `currency` (1000 = one unit) */
  priceMilli: number | null;
  currency: string | null;
};

/** One App Store Server Notification V2, verified. */
export type AppleNotice = { id: string; type: string; subtype: string | null; signedTransaction: string | null };

/** Data whose signature, app or environment does not verify: answered 400, nothing written. */
export class BadAppleSignature extends Error {}
/** Apple's revocation check could not be reached: answered 503, nothing written, sent again later. */
export class AppleUnavailable extends Error {}

/** The checks Snap asks of Apple's library. AppStoreVerifier is the real one; FakeApple keeps tests off the network. */
export type AppleVerifier = {
  transaction(jws: string, environments: readonly AppleEnvironment[]): Promise<AppleTransaction>;
  notification(signedPayload: string, environments: readonly AppleEnvironment[]): Promise<AppleNotice>;
};

declare global {
  var __snapApple: AppleVerifier | undefined;
}

const transactionOf = (t: Awaited<ReturnType<SignedDataVerifier["verifyAndDecodeTransaction"]>>): AppleTransaction => ({
  transactionId: t.transactionId ?? "",
  productId: t.productId ?? "",
  bundleId: t.bundleId ?? "",
  environment: String(t.environment ?? ""),
  appAccountToken: t.appAccountToken ? t.appAccountToken.toLowerCase() : null,
  revoked: t.revocationDate != null,
  priceMilli: typeof t.price === "number" ? t.price : null,
  currency: t.currency ?? null,
});

/**
 * Apple's official server library (@apple/app-store-server-library): the signature chain to Apple Root CA - G3, with
 * online checks on (certificate revocation, today's date), the bundle id and the environment. One verifier per
 * environment; each environment in the list is tried in turn, so a production server can take a Sandbox transaction
 * when its list holds Sandbox. Production also needs the app's Apple id (APPLE_APP_APPLE_ID); without it Production is
 * not tried.
 */
type Verifies = Pick<SignedDataVerifier, "verifyAndDecodeTransaction" | "verifyAndDecodeNotification">;

const libraryVerifier = (env: AppleEnvironment, appAppleId: number | undefined): Verifies =>
  new SignedDataVerifier([Buffer.from(APPLE_ROOT_CA_G3, "base64")], true, env === "Production" ? Environment.PRODUCTION : Environment.SANDBOX, APPLE_BUNDLE_ID, env === "Production" ? appAppleId : undefined);

export class AppStoreVerifier implements AppleVerifier {
  private verifiers = new Map<AppleEnvironment, Verifies>();
  /** `make` is the library's verifier; tests pass stand-ins to check the environment loop. */
  constructor(private appAppleId: number | undefined, private make: (env: AppleEnvironment, appAppleId: number | undefined) => Verifies = libraryVerifier) {}

  private verifier(env: AppleEnvironment): Verifies | null {
    if (env === "Production" && !this.appAppleId) return null;
    let v = this.verifiers.get(env);
    if (!v) {
      v = this.make(env, this.appAppleId);
      this.verifiers.set(env, v);
    }
    return v;
  }

  private async first<T>(environments: readonly AppleEnvironment[], check: (v: Verifies) => Promise<T>): Promise<T> {
    for (const env of environments) {
      const v = this.verifier(env);
      if (!v) continue;
      try {
        return await check(v);
      } catch (e) {
        // The library checks the app before the environment, and a Production verifier also compares appAppleId, which
        // a Sandbox notice does not carry: both mean "try the next environment". Each verifier checks the bundle id
        // itself, so another app's data fails in every one and is refused below.
        if (e instanceof VerificationException && (e.status === VerificationStatus.INVALID_ENVIRONMENT || e.status === VerificationStatus.INVALID_APP_IDENTIFIER)) continue;
        if (e instanceof VerificationException && e.status === VerificationStatus.RETRYABLE_VERIFICATION_FAILURE) throw new AppleUnavailable("Apple's revocation check did not answer");
        throw new BadAppleSignature(e instanceof VerificationException ? `verification status ${e.status}` : (e as Error).message);
      }
    }
    throw new BadAppleSignature("no accepted environment verified it");
  }

  transaction(jws: string, environments: readonly AppleEnvironment[]) {
    return this.first(environments, async (v) => transactionOf(await v.verifyAndDecodeTransaction(jws)));
  }

  notification(signedPayload: string, environments: readonly AppleEnvironment[]) {
    return this.first(environments, async (v) => {
      const n = await v.verifyAndDecodeNotification(signedPayload);
      return { id: n.notificationUUID ?? "", type: String(n.notificationType ?? ""), subtype: n.subtype ? String(n.subtype) : null, signedTransaction: n.data?.signedTransactionInfo ?? null };
    });
  }
}

/**
 * A stand-in for tests: `sign` returns an opaque string for a transaction or notice, which `transaction` and
 * `notification` read back only in an environment the list holds, as the library does. Nothing else verifies.
 */
export class FakeApple implements AppleVerifier {
  private signed = new Map<string, { env: string; value: AppleTransaction | AppleNotice }>();
  private n = 0;
  sign(t: Partial<AppleTransaction>): string {
    const value: AppleTransaction = { transactionId: `${2000000000 + ++this.n}`, productId: APPLE_FAST_SCAN_PRODUCT, bundleId: APPLE_BUNDLE_ID, environment: "Sandbox", appAccountToken: null, revoked: false, priceMilli: 990, currency: "USD", ...t };
    const jws = `fake-jws-${this.n}-${value.transactionId}`;
    this.signed.set(jws, { env: value.environment, value });
    return jws;
  }
  signNotice(notice: Partial<AppleNotice>, env = "Sandbox"): string {
    const value: AppleNotice = { id: `notice-${++this.n}`, type: "REFUND", subtype: null, signedTransaction: null, ...notice };
    const jws = `fake-notice-${this.n}`;
    this.signed.set(jws, { env, value });
    return jws;
  }
  private read(jws: string, environments: readonly AppleEnvironment[]) {
    const hit = this.signed.get(jws);
    if (!hit || !environments.includes(hit.env as AppleEnvironment)) throw new BadAppleSignature("not signed");
    return structuredClone(hit.value);
  }
  async transaction(jws: string, environments: readonly AppleEnvironment[]) { return this.read(jws, environments) as AppleTransaction; }
  async notification(signedPayload: string, environments: readonly AppleEnvironment[]) { return this.read(signedPayload, environments) as AppleNotice; }
}

/** The verifier: Apple's library with the server's settings. Tests set globalThis.__snapApple to a FakeApple. */
// one verifier per app id, kept for the process: the library caches the keys it has checked
let kept: { id: number | undefined; verifier: AppStoreVerifier } | null = null;

export function getApple(env: Record<string, string | undefined> = process.env): AppleVerifier {
  if (globalThis.__snapApple) return globalThis.__snapApple;
  const n = Number(env.APPLE_APP_APPLE_ID);
  const id = Number.isInteger(n) && n > 0 ? n : undefined;
  if (!kept || kept.id !== id) kept = { id, verifier: new AppStoreVerifier(id) };
  return kept.verifier;
}
