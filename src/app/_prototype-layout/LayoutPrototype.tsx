// PROTOTYPE: three layouts of the Portfolio page on "/", switchable via ?variant=A|B|C. Throwaway.
import { connection } from "next/server";
import { PrototypeSwitcher } from "@/components/PrototypeSwitcher";
import { loadEverything } from "./data";
import { LAYOUT_VARIANTS, VariantA, VariantB, VariantC } from "./Variants";

export async function LayoutPrototype({ variant }: { variant: string }) {
  await connection();
  const data = await loadEverything();
  return (
    <>
      {variant === "A" && <VariantA data={data} />}
      {variant === "B" && <VariantB data={data} />}
      {variant === "C" && <VariantC data={data} />}
      <PrototypeSwitcher param="variant" title="Layout" variants={LAYOUT_VARIANTS} />
    </>
  );
}
