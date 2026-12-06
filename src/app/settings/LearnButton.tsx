"use client";

import { useFormStatus } from "react-dom";

export function LearnButton() {
  const { pending } = useFormStatus();
  return <button className="btn" disabled={pending}>{pending ? "Learning…" : "Learn now"}</button>;
}
