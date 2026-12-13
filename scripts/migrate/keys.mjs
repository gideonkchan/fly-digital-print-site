// Small helpers shared by load.mjs and verify.mjs. Kept in their own file so verify.mjs never imports load.mjs:
// load.mjs runs as the main script with top-level await, and a file it imports that imports it back never
// finishes loading, so Node stopped with "unsettled top-level await" and the check never ran (owner's PC, 12 Dec).
import { createHash } from 'node:crypto';

export const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
// A company's external id: "M-" and a short hash of the customer key, so no email is stored in it.
export const companyExternalId = (key) => `M-${hash(key)}`;

// The old store's ship date, in the order's Additional details (12 Dec, owner).
export const SHIP_KEY = 'Shipped on the old store';
