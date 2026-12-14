import TabletsPanel from "../components/TabletsPanel.tsx";

/*
  The Check-in module. Today it holds the tablet management (pair, list, revoke); attendance and the
  "who is in today" view are added in the next step.
*/
export default function CheckIn() {
  return (
    <div className="space-y-10">
      <TabletsPanel />
    </div>
  );
}
