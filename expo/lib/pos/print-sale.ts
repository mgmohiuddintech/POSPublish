// Prints a saved sale's printouts on the printers chosen for them on this device, each following the branch's
// own print template. Used by the sale screen and by Print direct after checkout.
import { TEMPLATES, templateOn, type Template } from "./escpos";
import { printer } from "./printer";
import { deliveryBlocks, kitchenBlocks, receiptBlocks, type PrintBlock, type PrintPlace } from "./receipt";
import type { Sale, Settings } from "./types";

/** A sale's printout for one template, laid out by the branch's own print template. */
export function saleBlocks(sale: Sale, template: Template, place: PrintPlace, printing: Settings["printing"]): PrintBlock[] {
  const layout = printing[template === "receipt" ? "pos" : template];
  return template === "kitchen" ? kitchenBlocks(sale, place, layout) : template === "delivery" ? deliveryBlocks(sale, place, layout) : receiptBlocks(sale, place, layout);
}

/** Prints each wanted printout in turn and returns what went wrong, one line per printout that did not print. */
export async function printSale(sale: Sale, wanted: Template[], place: PrintPlace, printing: Settings["printing"]): Promise<string[]> {
  const problems: string[] = [];
  for (const template of wanted) {
    const result = await printer.print(template, saleBlocks(sale, template, place, printing));
    if (!result.ok) problems.push(`${TEMPLATES.find((item) => item.id === template)?.label ?? ""}: ${result.problem}`);
  }
  return problems;
}

/**
 * The printouts that print by themselves after a sale and have a printer on this device. Delivery never does,
 * and neither does a Kitchen printout the branch switched off.
 */
export async function printsAfterSale(printing: Settings["printing"]): Promise<Template[]> {
  await printer.ready;
  return (["receipt", "kitchen"] as const).filter((template) => templateOn(template, printing) && printer.choice(template).kind !== "none");
}
