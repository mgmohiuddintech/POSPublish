import {
  addPriceListItemsFn,
  deletePriceListFn,
  listPriceListItemsFn,
  listPriceListsFn,
  removePriceListItemFn,
  savePriceListFn,
  setBranchPriceListFn,
  setPriceListPriceFn,
} from "@/lib/beanz-price-lists.functions";

import { request } from "./supabase-auth";
import type { PosApi } from "./types";

type SupabasePriceListApi = Pick<
  PosApi,
  | "listPriceLists"
  | "savePriceList"
  | "deletePriceList"
  | "listPriceListItems"
  | "addPriceListItems"
  | "setPriceListPrice"
  | "removePriceListItem"
  | "setBranchPriceList"
>;

/** The Price Lists screen; every call is checked again on the server. */
export function createSupabasePriceListApi(): SupabasePriceListApi {
  return {
    async listPriceLists(_session, company) {
      return request(listPriceListsFn({ data: { companyId: company.id } }));
    },
    async savePriceList(_session, company, input) {
      return request(savePriceListFn({ data: { companyId: company.id, name: input.name, ...(input.id ? { id: input.id } : {}) } }));
    },
    async deletePriceList(_session, company, listId) {
      await request(deletePriceListFn({ data: { companyId: company.id, listId } }));
    },
    async listPriceListItems(_session, company, listId, filter) {
      return request(
        listPriceListItemsFn({ data: { companyId: company.id, listId, search: filter.search, ...(filter.groupId ? { groupId: filter.groupId } : {}) } }),
      );
    },
    async addPriceListItems(_session, company, listId, choice) {
      return request(addPriceListItemsFn({ data: { companyId: company.id, listId, choice } }));
    },
    async setPriceListPrice(_session, company, listId, productId, price) {
      await request(setPriceListPriceFn({ data: { companyId: company.id, listId, productId, price } }));
    },
    async removePriceListItem(_session, company, listId, productId) {
      await request(removePriceListItemFn({ data: { companyId: company.id, listId, productId } }));
    },
    async setBranchPriceList(_session, company, branchId, listId) {
      await request(setBranchPriceListFn({ data: { companyId: company.id, branchId, listId } }));
    },
  };
}
