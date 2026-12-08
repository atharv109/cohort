import type { Metadata } from "next";
import { StudyFlow } from "@/components/study/StudyFlow";

export const metadata: Metadata = {
  title: "New study",
  description: "Create a study, read its protocol, and approve the assumptions Cohort will watch.",
};

export default function NewStudyPage() {
  return <StudyFlow />;
}
