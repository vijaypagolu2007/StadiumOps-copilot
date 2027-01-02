import type { MultilingualMessage, ScenarioId } from "@/shared/types";
import { translations } from "@/shared/data";

export function buildMultilingualMessages(
  scenarioId: ScenarioId,
): MultilingualMessage[] {
  const englishFallback = translations["en"]?.[scenarioId] ?? "";
  return Object.entries(translations).map(([language, bundle]) => {
    const text = bundle?.[scenarioId] ?? englishFallback;
    return {
      language,
      label: bundle?.label ?? language,
      channels: ["app", "led"],
      appText: text,
      ledText: text,
      dir: language === "ar" ? "rtl" : "ltr",
    };
  });
}
