import { z } from "zod";

export const HIRING_OPTIONS = ["Just exploring", "1-5 engineers a year", "6-20 engineers a year", "20+ engineers a year"] as const;

const trimmed = (max: number) => z.string().trim().max(max);

export const LeadSchema = z.object({
  name: trimmed(120).min(1),
  email: trimmed(200).email(),
  company: trimmed(160).min(1),
  role: trimmed(120).optional(),
  hiring: z.enum(HIRING_OPTIONS).optional(),
  message: trimmed(2000).optional(),
  /** Honeypot: hidden from people, filled by bots. Anything here means "pretend success, store nothing". */
  website: z.string().max(500).optional(),
});
