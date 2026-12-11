import { Suspense } from "react";
import PatientFile from "@/screens/PatientFile";

// /patient/?id=… : a query string, because a static export has no server to render /patients/<id>.
export default function Page() {
  return (
    <Suspense>
      <PatientFile />
    </Suspense>
  );
}
