import type { Db } from "@/server/db/factory";
import { platformSignIn } from "@/server/modules/platform-auth";
import { confirmPlatformEnrolment, finishPlatformEnrolment, getEnrolmentView, verifyPlatformSecondStep } from "@/server/modules/platform-2fa";
import type { PlatformLoginLimiters } from "@/server/security/platform-limiters";
import { RateLimiter } from "@/server/security/rate-limit";
import { totpCode } from "@/server/platform/totp";

export const roomyLimiters = (): PlatformLoginLimiters => ({ perIp: new RateLimiter(1000, 1000), perEmail: new RateLimiter(1000, 1000) });

/** Remembers each test admin's TOTP secret (read from the enrolment view, as a person would). */
export const knownSecrets = new Map<string, string>();
/** A clock that moves 30 s forward per use so codes never collide with the replay guard. */
let offset = 0;
export const nextClock = () => {
  offset += 30_000;
  const t = Date.now() + offset;
  return () => t;
};

/** Full two-step sign-in: password, then enrolment (first time) or a fresh code. */
export async function signInWith2fa(db: Db, email: string, password: string, ip = "203.0.113.5", limiters = roomyLimiters()) {
  const c = await platformSignIn(db, { email, password, ip }, limiters);
  if (c.next === "enrol") {
    const view = await getEnrolmentView(db, c.token);
    if (!view || view.state !== "enrol") throw new Error("no enrolment view");
    knownSecrets.set(email, view.secret);
    const clock = nextClock();
    const { recoveryCodes } = await confirmPlatformEnrolment(db, { token: c.token, code: totpCode(view.secret, clock()), ip }, limiters, clock);
    const s = await finishPlatformEnrolment(db, { token: c.token, ip });
    return { ...s, recoveryCodes, adminId: c.adminId };
  }
  const secret = knownSecrets.get(email);
  if (!secret) throw new Error("unknown secret");
  const clock = nextClock();
  const s = await verifyPlatformSecondStep(db, { token: c.token, code: totpCode(secret, clock()), ip }, limiters, clock);
  return { ...s, recoveryCodes: [] as string[], adminId: c.adminId };
}
