"use client";

import { PageError } from "@/components/participant/PageStates";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return <PageError reset={reset} />;
}
