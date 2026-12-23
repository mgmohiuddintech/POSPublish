/**
 * The live integration with the existing backend.
 *
 * Each function is where one backend call and its request/response mapping belong:
 * call `apiRequest(endpoints.<name>, ...)` from ./client and map the response to the
 * types in ./types. Until the real API contract is supplied, every call reports that the
 * integration is not configured. It never returns sample data.
 */
import { ApiError, type PosApi } from "./types";

function notConfigured(): never {
  throw new ApiError("not_configured", "The API connection is not set up yet.");
}

export const liveApi: PosApi = {
  async getBranding() { return notConfigured(); },
  async saveBranding() { return notConfigured(); },
  async saveWebSale() { return notConfigured(); },
  async listSystemCompanies() { return notConfigured(); },
  async addCompany() { return notConfigured(); },
  async listPriceLists() { return notConfigured(); },
  async savePriceList() { return notConfigured(); },
  async deletePriceList() { return notConfigured(); },
  async listPriceListItems() { return notConfigured(); },
  async addPriceListItems() { return notConfigured(); },
  async setPriceListPrice() { return notConfigured(); },
  async removePriceListItem() { return notConfigured(); },
  async setBranchPriceList() { return notConfigured(); },
  async listCompanyAdmins() { return notConfigured(); },
  async setAdminCompanies() { return notConfigured(); },
  async moveUser() { return notConfigured(); },
  async deleteMasterData() { return notConfigured(); },
  async resetInvoiceNumbers() { return notConfigured(); },
  async changeOwnPassword() { return notConfigured(); },
  async getSalesReport() { return notConfigured(); },
  async login() {
    return notConfigured();
  },
  async loginWithCard() {
    return notConfigured();
  },
  async listCompanies() {
    return notConfigured();
  },
  async listBranches() {
    return notConfigured();
  },
  async listCatalog() {
    return notConfigured();
  },
  async saveCatalogRecord() {
    return notConfigured();
  },
  async saveItem() {
    return notConfigured();
  },
  async uploadItemPhoto() {
    return notConfigured();
  },
  async listManagedBranches() {
    return notConfigured();
  },
  async createBranch() {
    return notConfigured();
  },
  async updateBranch() {
    return notConfigured();
  },
  async setBranchUsers() {
    return notConfigured();
  },
  async listBranchDevices() {
    return notConfigured();
  },
  async decideBranchDevice() {
    return notConfigured();
  },
  async getCompanyDetails() {
    return notConfigured();
  },
  async updateCompanyDetails() {
    return notConfigured();
  },
  async uploadCompanyLogo() {
    return notConfigured();
  },
  async applyContext() {
    return notConfigured();
  },
  async listProducts() {
    return notConfigured();
  },
  async getSettings() {
    return notConfigured();
  },
  async saveSettings() {
    return notConfigured();
  },
  async listTables() {
    return notConfigured();
  },
  async listDiscountOptions() {
    return notConfigured();
  },
  async listPromotions() {
    return notConfigured();
  },
  async createPromotion() {
    throw new ApiError("forbidden", "Offers are supplied by the API and cannot be changed here.");
  },
  async setPromotionActive() {
    throw new ApiError("forbidden", "Offers are supplied by the API and cannot be changed here.");
  },
  async verifyLicense() {
    return notConfigured();
  },
  async register() {
    return notConfigured();
  },
  async listUsers() {
    return notConfigured();
  },
  async createUser() {
    return notConfigured();
  },
  async setUserActive() {
    return notConfigured();
  },
  async setUserScreens() {
    return notConfigured();
  },
  async findSaleForReturn() {
    return notConfigured();
  },
  async returnSale() {
    return notConfigured();
  },
  async listReturns() {
    return notConfigured();
  },
  async listPurchases() {
    return notConfigured();
  },
  async purchaseCashBoxes() {
    return notConfigured();
  },
  async payPurchase() {
    return notConfigured();
  },
  async attachPurchaseFile() {
    return notConfigured();
  },
  async removePurchaseAttachment() {
    return notConfigured();
  },
  async listRawMaterials() {
    return notConfigured();
  },
  async addRawMaterial() {
    return notConfigured();
  },
  async recordPurchase() {
    return notConfigured();
  },
  async setUserPassword() {
    return notConfigured();
  },
  async shiftPeople() {
    return notConfigured();
  },
  async forceCloseShift() {
    return notConfigured();
  },
  async collectionCode() {
    return notConfigured();
  },
  async startCollectionCode() {
    return notConfigured();
  },
  async confirmCollectionCode() {
    return notConfigured();
  },
  async holdOrder() {
    return notConfigured();
  },
  async checkout() {
    return notConfigured();
  },
  async syncOfflineSale() {
    return notConfigured();
  },
  async getShift() {
    return notConfigured();
  },
  async openShift() {
    return notConfigured();
  },
  async closeShift() {
    return notConfigured();
  },
  async listShifts() {
    return notConfigured();
  },
  async openShifts() {
    return notConfigured();
  },
  async listPaymentPlatforms() {
    return notConfigured();
  },
  async listHeldOrders() {
    return notConfigured();
  },
  async resumeHeldOrder() {
    return notConfigured();
  },
  async listStockInRules() {
    return notConfigured();
  },
  async stockIn() {
    return notConfigured();
  },
  async stockOut() {
    return notConfigured();
  },
  async listStockTransactions() {
    return notConfigured();
  },
  async findCustomerByCard() {
    return notConfigured();
  },
  async logout() {
    return notConfigured();
  },
};
