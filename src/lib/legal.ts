/** Shared facts for the legal pages. Set LEGAL_ENTITY_NAME and LEGAL_CONTACT_EMAIL in the environment once the operating entity is known. */
export const LEGAL_UPDATED = "7 November 2026";
export const LEGAL_ENTITY = process.env.LEGAL_ENTITY_NAME?.trim() || "SpecRank";
export const LEGAL_EMAIL = process.env.LEGAL_CONTACT_EMAIL?.trim() || "";

/** Service providers that touch candidate or customer data. Keep in sync with the stack. */
export const SUBPROCESSORS = [
  { name: "Vercel", purpose: "Application hosting and serverless compute" },
  { name: "Supabase", purpose: "Database and private storage for recordings and snapshots" },
  { name: "Clerk", purpose: "Sign-in for company users" },
  { name: "E2B", purpose: "Isolated sandboxes that run candidate and AI-generated code" },
  { name: "Google (Gemini)", purpose: "AI models that act as the junior coder, grade answers and review flagged webcam frames. Other AI providers may be used if a customer is configured for them" },
] as const;
