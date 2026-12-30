import { CheckCircle, Handshake, Question } from "@phosphor-icons/react";
import type { ItemKind } from "@/lib/types";

const ICONS = { task: CheckCircle, decision: Handshake, question: Question } as const;

/** Значок вида: один и тот же в итогах и в карточке справа. Цвет берётся из --kind-* (см. results.css). */
export function KindIcon({ kind, size = 20 }: { kind: Exclude<ItemKind, "answer">; size?: number }) {
  const Icon = ICONS[kind];
  return <Icon className={`kind-icon kind-${kind}`} size={size} weight="fill" aria-hidden="true" />;
}
