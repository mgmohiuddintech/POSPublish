import type { NewCompanyInput, RegistrationInput } from "@/integrations/beanz";

export const BUSINESS_TYPES = [
  "Coffee shop / Café",
  "Restaurant",
  "Bakery",
  "Retail store",
  "Grocery / Supermarket",
  "Pharmacy",
  "Other",
] as const;

export const SIGNUP_STEPS = ["Your details", "Company", "License key", "Admin user"] as const;

export interface SignupForm {
  fullName: string;
  email: string;
  phone: string;
  companyName: string;
  businessType: string;
  companyPhone: string;
  address: string;
  city: string;
  country: string;
  branchName: string;
  licenseKey: string;
  username: string;
  password: string;
  confirmPassword: string;
}

export const emptySignupForm: SignupForm = {
  fullName: "",
  email: "",
  phone: "",
  companyName: "",
  businessType: "",
  companyPhone: "",
  address: "",
  city: "",
  country: "",
  branchName: "Main Branch",
  licenseKey: "",
  username: "",
  password: "",
  confirmPassword: "",
};

export type SignupErrors = Partial<Record<keyof SignupForm, string>>;

export const MIN_PASSWORD_LENGTH = 8;

/** Username rules shared by signup and the admin's "Add user" form. */
export function usernameError(username: string): string | null {
  const value = username.trim();
  if (!value) return "Enter a username.";
  if (value.length < 3) return "Use at least 3 characters.";
  if (!/^[a-zA-Z0-9._-]+$/.test(value)) return "Use letters, numbers, dots, dashes or underscores only.";
  return null;
}

export function passwordError(password: string): string | null {
  if (!password) return "Enter a password.";
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  return null;
}

/** Errors for one signup step (0-based); an empty object means the step may continue. */
export function validateSignupStep(step: number, form: SignupForm): SignupErrors {
  const errors: SignupErrors = {};
  if (step === 0) {
    if (!form.fullName.trim()) errors.fullName = "Enter your full name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = "Enter a valid email address.";
  } else if (step === 1) {
    if (!form.companyName.trim()) errors.companyName = "Enter the company name.";
    if (!form.businessType) errors.businessType = "Choose the type of business.";
    if (!form.branchName.trim()) errors.branchName = "Enter a name for the first branch.";
  } else if (step === 2) {
    if (!form.licenseKey.trim()) errors.licenseKey = "Enter your license key.";
  } else if (step === 3) {
    const username = usernameError(form.username);
    if (username) errors.username = username;
    const password = passwordError(form.password);
    if (password) errors.password = password;
    else if (form.confirmPassword !== form.password) errors.confirmPassword = "The passwords don't match.";
  }
  return errors;
}

export const emptyNewCompany: NewCompanyInput = {
  name: "",
  businessType: "",
  phone: "",
  address: "",
  city: "",
  country: "",
  branchName: "Main Branch",
  licenseKey: "",
};

export type NewCompanyProblems = Partial<Record<keyof NewCompanyInput, string>>;

/** The same company rules as signup, for a company added from inside the website. */
export function newCompanyProblems(input: NewCompanyInput): NewCompanyProblems {
  const problems: NewCompanyProblems = {};
  if (!input.name.trim()) problems.name = "Enter the company name.";
  if (!input.businessType) problems.businessType = "Choose the type of business.";
  if (!input.branchName.trim()) problems.branchName = "Enter a name for the first branch.";
  if (!input.licenseKey.trim()) problems.licenseKey = "Enter the licence key.";
  return problems;
}

export function toRegistration(form: SignupForm): RegistrationInput {
  return {
    owner: { fullName: form.fullName.trim(), email: form.email.trim(), phone: form.phone.trim() },
    company: {
      name: form.companyName.trim(),
      businessType: form.businessType,
      phone: form.companyPhone.trim(),
      address: form.address.trim(),
      city: form.city.trim(),
      country: form.country.trim(),
      branchName: form.branchName.trim(),
    },
    licenseKey: form.licenseKey.trim(),
    admin: { username: form.username.trim(), password: form.password },
  };
}
