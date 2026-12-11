import { Suspense } from "react";
import Lookup from "@/screens/Lookup";

// /lookup/?gpid=… : a query string, because a static export has no server to render /lookup/<id>.
export default function Page() {
  return (
    <Suspense>
      <Lookup />
    </Suspense>
  );
}
