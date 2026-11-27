import { config } from "./env";
export function isLimited(recentAttempts: number, max = config.loginMaxAttempts): boolean {
  return recentAttempts >= max;
}
