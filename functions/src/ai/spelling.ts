/**
 * Wolof, spelled the way Gambians write it.
 *
 * Gambians write Wolof day to day — on WhatsApp, Facebook, in the papers —
 * without the Senegalese accent marks: jerejef, leegi, tambali, not jërëjëf,
 * léegi, tàmbali. A caption in the Senegalese spelling reads as Senegalese
 * to the person holding the phone, which is the complaint this answers.
 *
 * The rules ask the model for the Gambian spelling and it mostly obeys; this
 * catches the rest (gëna, mën, kër…), so no Wolof TALK shows or says carries
 * an accent mark. Only the grave, acute and diaeresis go: ñ keeps its tilde
 * and ŋ is a letter of its own. The voice reads the plain spelling correctly
 * (checked on the recorded landing lines, 2026-12-17).
 *
 * Mandinka and Pulaar are left exactly as written: their ñ, ŋ and hooked
 * letters are the language, not an accent.
 */
export function gambianSpelling(language: string, text: string): string {
  if (language !== "wolof" || !text) return text;
  return text.normalize("NFD").replace(/[̀́̈]/g, "").normalize("NFC");
}
