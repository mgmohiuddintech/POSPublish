import type { Company, CompanyDetailsInput } from "@/integrations/beanz/types";

export const COMPANY_LOGO_MAX_BYTES = 1_000_000;
export const COMPANY_LOGO_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export function companyLogoProblem(file: { type: string; size: number }): string | null {
  if (!COMPANY_LOGO_EXTENSIONS[file.type]) return "Choose a PNG, JPEG or WebP image.";
  if (file.size === 0) return "The selected image is empty.";
  if (file.size > COMPANY_LOGO_MAX_BYTES) return "The logo must be 1 MB or smaller.";
  return null;
}

export function companyDetailsInput(company: Company): CompanyDetailsInput {
  return {
    name: company.name,
    businessType: company.businessType ?? "",
    registrationNumber: company.registrationNumber ?? "",
    vatRegistrationNumber: company.vatRegistrationNumber ?? "",
    vatRegistrationName: company.vatRegistrationName ?? "",
    email: company.email ?? "",
    phone: company.phone ?? "",
    address: company.address ?? "",
    city: company.city ?? "",
    country: company.country ?? "",
  };
}

export function trimmedCompanyDetails(input: CompanyDetailsInput): CompanyDetailsInput {
  return {
    name: input.name.trim(),
    businessType: input.businessType.trim(),
    registrationNumber: input.registrationNumber.trim(),
    vatRegistrationNumber: input.vatRegistrationNumber.trim(),
    vatRegistrationName: input.vatRegistrationName.trim(),
    email: input.email.trim(),
    phone: input.phone.trim(),
    address: input.address.trim(),
    city: input.city.trim(),
    country: input.country.trim(),
  };
}
