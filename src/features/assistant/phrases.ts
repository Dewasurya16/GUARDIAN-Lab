/**
 * Dian's fixed spoken sentences about pages and choices, built from the catalog. Shared by the server engine and the
 * voice cache (which keeps their audio), so both say exactly the same words.
 */
import { ASSISTANT_FEATURES, spokenName, type AssistantFeature, type AssistantPage } from "./catalog";
import { choiceReply, type ChoiceOption } from "./choices";

export const toOption = (target: AssistantPage | AssistantFeature): ChoiceOption => ({ id: target.id, title: target.title, spoken: spokenName(target) });

/** "menu", "layanan apa saja": every service, numbered. */
export const MENU_REPLY = choiceReply(ASSISTANT_FEATURES.map(toOption), "Ini layanan yang bisa saya bantu.");
/** The agent answered in English and did nothing: ask again, and point to the menu. */
export const NOT_UNDERSTOOD = "Maaf, bisa diulangi? Atau ucapkan menu untuk melihat pilihan layanan.";

export const openedSay = (spoken: string) => `Halaman ${spoken} terbuka.`;
export const filledSay = (spoken: string) => `Halaman ${spoken} terbuka dan kolom sudah terisi. Ucapkan jalankan untuk memulai.`;

/**
 * What Dian says when a chosen service opens without values: the one field to say (it becomes the dictation target),
 * or a general ask when there are several.
 */
export function pickedArrival(target: AssistantPage | AssistantFeature): { say: string; field?: string } {
  const spoken = spokenName(target);
  if (!("fields" in target)) return { say: openedSay(spoken) };
  const [only, ...rest] = target.fields;
  return only && !rest.length ? { say: `Halaman ${spoken} terbuka. Sebutkan ${only.label.toLowerCase()}.`, field: only.label }
    : { say: `Halaman ${spoken} terbuka. Sebutkan yang ingin diperiksa.` };
}
