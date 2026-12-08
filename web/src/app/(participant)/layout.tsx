import { ParticipantShell } from "@/components/ParticipantShell";

// Participants never log in: /join/[code] records consent and issues a device token.
export default function ParticipantLayout({ children }: { children: React.ReactNode }) {
  return <ParticipantShell>{children}</ParticipantShell>;
}
