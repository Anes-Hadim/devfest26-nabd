import TechnicalPage from "@/components/TechnicalPage";
import Demo from "@/screens/Demo";

export default function Page() {
  return (
    <TechnicalPage tool="demo" demoOnly>
      <Demo />
    </TechnicalPage>
  );
}
