import TabletsPanel from "../components/TabletsPanel.tsx";
import TodayPanel from "../components/TodayPanel.tsx";

/*
  The Check-in module: who is here today (with manual check-in and out), and the shared tablets (pair, list, remove).
*/
export default function CheckIn() {
  return (
    <div className="space-y-10">
      <TodayPanel />
      <TabletsPanel />
    </div>
  );
}
