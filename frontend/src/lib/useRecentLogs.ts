import { useEffect, useState } from "react";
import { collection, limit, onSnapshot, orderBy, query, type Firestore } from "firebase/firestore";
import { authErrorMessage } from "./authErrors.ts";
import { parseLog, type LogEntry } from "./logs.ts";

export interface RecentLogs {
  entries: LogEntry[];
  skipped: number;
  status: "loading" | "ready" | "error";
  error: string;
}

/* The newest log entries, followed live (an entry just saved on this device shows at once, marked pending until confirmed). */
export function useRecentLogs(db: Firestore | undefined, orgId: string | undefined, count = 50): RecentLogs {
  const [state, setState] = useState<RecentLogs>({ entries: [], skipped: 0, status: "loading", error: "" });
  useEffect(() => {
    if (!db || !orgId) return;
    setState((current) => ({ ...current, status: "loading" }));
    return onSnapshot(
      query(collection(db, "organizations", orgId, "logs"), orderBy("loggedAt", "desc"), limit(count)),
      { includeMetadataChanges: true },
      (snapshot) => {
        const entries: LogEntry[] = [];
        let skipped = 0;
        for (const document of snapshot.docs) {
          const entry = parseLog(document.id, document.data({ serverTimestamps: "estimate" }), document.metadata.hasPendingWrites);
          if (entry) entries.push(entry);
          else skipped += 1;
        }
        setState({ entries, skipped, status: "ready", error: "" });
      },
      (error) => setState({ entries: [], skipped: 0, status: "error", error: authErrorMessage(error) }),
    );
  }, [db, orgId, count]);
  return state;
}
