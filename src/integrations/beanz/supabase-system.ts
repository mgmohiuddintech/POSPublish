import {
  addCompanyFn,
  listCompanyAdminsFn,
  setAdminCompaniesFn,
  deleteMasterDataFn,
  getBrandingFn,
  listSystemCompaniesFn,
  resetInvoiceNumbersFn,
  saveBrandingFn,
  saveWebSaleFn,
} from "@/lib/beanz-system.functions";
import { normalizeBranding } from "@/pos/branding";

import { request } from "./supabase-auth";
import { getSupabaseBrowser } from "./supabase-browser";
import { ApiError, type PosApi } from "./types";

type SupabaseSystemApi = Pick<
  PosApi,
  | "getBranding"
  | "saveBranding"
  | "saveWebSale"
  | "listSystemCompanies"
  | "addCompany"
  | "listCompanyAdmins"
  | "setAdminCompanies"
  | "deleteMasterData"
  | "resetInvoiceNumbers"
  | "changeOwnPassword"
>;

/** Every call is checked again on the server; the browser's `systemAdmin` flag only shows the link. */
export function createSupabaseSystemApi(): SupabaseSystemApi {
  return {
    async getBranding() {
      return normalizeBranding(await request(getBrandingFn()));
    },
    async saveBranding(_session, input) {
      return normalizeBranding(await request(saveBrandingFn({ data: input })));
    },
    async saveWebSale(_session, enabled) {
      return normalizeBranding(await request(saveWebSaleFn({ data: { enabled } })));
    },
    async listSystemCompanies() {
      return request(listSystemCompaniesFn());
    },
    async listCompanyAdmins() {
      return request(listCompanyAdminsFn());
    },
    async setAdminCompanies(_session, userId, companyIds) {
      return request(setAdminCompaniesFn({ data: { userId, companyIds } }));
    },
    async addCompany(_session, input) {
      return request(addCompanyFn({ data: input }));
    },
    async deleteMasterData(_session, companyId, confirmName) {
      return request(deleteMasterDataFn({ data: { companyId, confirmName } }));
    },
    async resetInvoiceNumbers(_session, companyId, confirmName, deleteSales) {
      return request(resetInvoiceNumbersFn({ data: { companyId, confirmName, deleteSales } }));
    },
    async changeOwnPassword(_session, password) {
      const { error } = await getSupabaseBrowser().auth.updateUser({ password });
      if (error) throw new ApiError("server", "The password could not be changed.");
    },
  };
}
