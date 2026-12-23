import { Board } from "@/components/board";
import { SetupGate } from "@/components/setup-gate";

export default function CalendarScreen() {
  return (
    <SetupGate>
      <Board calendar />
    </SetupGate>
  );
}
