// Weekly landing pages (/look/<slug>). One JSON file per week, newest first.
// To add a week: drop <slug>.json here (shape: Look in src/lib/looks.ts), put its photos in public/looks/<slug>/,
// and add it to the top of LOOKS. /look always redirects to LOOKS[0].
import type { Look } from "@/lib/looks";
import w48Living from "./2026-w48-living.json";
import look2026W49Bedroom from "./2026-w49-bedroom.json";

export const LOOKS: Look[] = [look2026W49Bedroom, w48Living];
