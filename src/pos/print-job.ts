import { prepareQrLines } from "@/pos/print-qr";
import type { Company, PrintDestination, PrintProfile } from "@/integrations/beanz/types";
import { demoNativeBlocks } from "@/pos/demo-printing";
import { getNativeAssignments, NativePrintError, nativePrintingAvailable, nativePrintMessage, printNativeBlocks } from "@/pos/native-printing";
import { currentPrintDevice, printDirect, PrintHelperError, printHelperMessage, requiredLogoData, type PrintLine } from "@/pos/print-helper";

/**
 * Sends lines straight to the template's assigned printer (mobile app bridge or the Windows helper) and
 * returns that printer's name. Never falls back to the browser's print window.
 */
export async function sendDirectPrint(destination: PrintDestination, profile: PrintProfile, company: Company, lines: readonly PrintLine[]): Promise<string> {
  if (profile.mode === "web") throw new Error("A web address only opens the printer's page. Choose Direct printer in Settings to print this.");
  if (nativePrintingAvailable()) {
    const assigned = (await getNativeAssignments())[destination];
    if (!assigned) throw new NativePrintError("no_assignment");
    await printNativeBlocks(destination, profile, assigned.printerId, demoNativeBlocks(lines), company);
    return assigned.printerName;
  }
  if (currentPrintDevice() === "windows" && profile.printerName.trim()) {
    const prepared = await prepareQrLines(lines);
    const logo = await requiredLogoData(profile, company);
    await printDirect({ printer: profile.printerName, paperWidth: profile.paperWidth, title: profile.heading, lines: prepared, ...(logo ? { logo } : {}) });
    return profile.printerName;
  }
  throw new Error("Direct printing is not connected or no printer is assigned. Choose a printer in Settings, or enable Print preview to open the print popup.");
}

export function printFailureMessage(error: unknown): string {
  if (error instanceof NativePrintError) return nativePrintMessage(error);
  if (error instanceof PrintHelperError) return printHelperMessage(error);
  return error instanceof Error ? error.message : "Printing could not finish. Please try again.";
}
