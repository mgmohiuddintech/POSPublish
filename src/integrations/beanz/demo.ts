/**
 * Preview mode only (VITE_ENABLE_DEMO_MODE=true): in-memory sample data, no network calls.
 * Never used as a fallback when the real API fails. Anything created here (signups, users)
 * lives in memory and is gone on reload.
 */
import { adminCompaniesProblem, mayBeMoved, moveProblems } from "@/pos/company-admins";
import { branchProblems, canOpenBranch, trimmedBranchInput } from "@/pos/branches";
import { attachmentMatches, attachmentProblem, materialProblem, purchaseDue, purchasePaymentProblem, purchaseProblem, purchaseTotals, unitPrice, type Purchase, type PurchaseCashBox, type RawMaterial } from "@/pos/purchases";
import { buildShift, MANAGER_NO_SHIFT, mayCollect, maySell, openShiftBranches, type Shift, type ShiftRecord, type ShiftTotal } from "@/pos/shifts";
import { authenticatorLink, matchingStep, newSecret } from "@/pos/totp";
import { catalogRecordProblem, itemSaveProblem } from "@/pos/catalog";
import { variantFullName } from "@/pos/variants";
import { DEFAULT_PRICE_LIST_NAME, PRICE_LIST_PAGE, branchPrice, priceListNameProblem, priceProblem, withBranchPrices } from "@/pos/price-lists";
import lasaniLogo from "@/assets/companies/lasani-cafe-logo.png.asset.json";
import peacockLogo from "@/assets/companies/peacock-restaurant-logo.png.asset.json";
import keetaLogo from "@/assets/platforms/keeta.png.asset.json";
import noonLogo from "@/assets/platforms/noon.png.asset.json";
import hungerstationLogo from "@/assets/platforms/hungerstation.png.asset.json";
import jahezLogo from "@/assets/platforms/jahez.png.asset.json";
import { branchPricing, cleanCustomer } from "@/pos/cart";
import { buildSale, paymentMethodEnabled, paymentProblem, priceSale, sameTotal, settlePayment } from "@/pos/checkout";
import { offlineSaleProblem, saleFromOffline } from "@/pos/offline";
import { normalizeCardNumber } from "@/pos/nfc";
import { orderTotals } from "@/pos/order";
import { companyLogoProblem, trimmedCompanyDetails } from "@/pos/company";
import { DEFAULT_SETTINGS, adsLink, normalizeSettings } from "@/pos/settings";
import { stockInIncrease } from "@/pos/stock";
import { mayManageCatalog, mayOpen, screenChoice, type ScreenAccess } from "@/pos/permissions";
import { paymentLabel } from "@/pos/reports";
import { returnAmounts, returnProblem, type ReturnableSale, type SaleReturn } from "@/pos/returns";
import { newCompanyProblems, passwordError } from "@/signup/validation";
import {
  brandingProblems,
  dangerConfirmed,
  defaultBranding,
  normalizeBranding,
  webSaleOn,
  WEB_SALE_OFF,
  type SystemBranding,
} from "@/pos/branding";

import {
  ApiError,
  type Branch,
  type BranchInput,
  type CatalogCustomer,
  type CatalogDiscount,
  type CatalogGroup,
  type CatalogItem,
  type CatalogPlatform,
  type CatalogTable,
  type ManagedBranch,
  type Company,
  type CompanyDetailsInput,
  type DiscountOption,
  type HeldOrder,
  type OrderDraft,
  type PosApi,
  type Sale,
  type OrderCustomer,
  type Product,
  type Promotion,
  type StockInRule,
  type StockTransaction,
  type StockTransactionType,
  type Session,
  type StaffUser,
  type CompanyAdmin,
  type UserRole,
  type SystemSettings,
} from "./types";

interface DemoAccount {
  id: string;
  username: string;
  password: string;
  displayName: string;
  active: boolean;
  memberships: { companyId: string; role: UserRole; branchIds?: string[]; hiddenScreens?: string[]; extraScreens?: string[] }[];
  /** Sample system admin: may open the Danger Zone in preview. */
  systemAdmin?: boolean;
  /** A Supabase-signed-in user allowed to use sample POS data; never accepted by demo login. */
  external?: boolean;
}

export const DEMO_PASSWORD = "demo1234";
export const DEMO_LICENSE_KEY = "BEANZ-DEMO-2026-0001";
/** Sample branch keys for preview mode. Each one adds a single branch, like a real issued key. */
export const DEMO_BRANCH_LICENSE_KEYS = [
  "BEANZ-DEMO-BRANCH-0001",
  "BEANZ-DEMO-BRANCH-0002",
  "BEANZ-DEMO-BRANCH-0003",
  "BEANZ-DEMO-BRANCH-0004",
  "BEANZ-DEMO-BRANCH-0005",
] as const;
const unusedBranchKeys = new Set<string>(DEMO_BRANCH_LICENSE_KEYS);
const disabledBranchIds = new Set<string>();

/** The two sample accounts described on the sign-in screen. */
export const demoPreviewAccounts = [
  { username: "manager", note: "admin of Lasani Cafe and Peacock Restaurant" },
  { username: "cashier", note: "cashier at Peacock Restaurant, one branch" },
] as const;

const accounts: DemoAccount[] = [
  {
    id: "u-manager",
    username: "manager",
    password: DEMO_PASSWORD,
    displayName: "Syed Wayez",
    active: true,
    systemAdmin: true,
    memberships: [
      { companyId: "c-lasani", role: "admin" },
      { companyId: "c-peacock", role: "admin" },
    ],
  },
  {
    id: "u-cashier",
    username: "cashier",
    password: DEMO_PASSWORD,
    displayName: "Sam Okafor",
    active: true,
    memberships: [{ companyId: "c-peacock", role: "cashier", branchIds: ["b-pc-1"] }],
  },
  {
    id: "u-nw-cashier",
    username: "lena",
    password: DEMO_PASSWORD,
    displayName: "Lena Fischer",
    active: true,
    memberships: [
      { companyId: "c-lasani", role: "cashier", branchIds: ["b-ls-1", "b-ls-2", "b-ls-3", "b-ls-4"] },
    ],
  },
];

const companies: Omit<Company, "role">[] = [
  { id: "c-lasani", name: "Lasani Cafe", code: "LSN", logoUrl: lasaniLogo.url, vatRegistrationName: "Lasani Cafe (Demo)", vatRegistrationNumber: "300000000000003" },
  { id: "c-peacock", name: "Peacock Restaurant", code: "PCK", logoUrl: peacockLogo.url, vatRegistrationName: "Peacock Restaurant (Demo)", vatRegistrationNumber: "300000000000003" },
];

const branches: Branch[] = [
  { id: "b-ls-1", companyId: "c-lasani", name: "Malaz Branch", code: "LSN-01" },
  { id: "b-ls-2", companyId: "c-lasani", name: "Murabba Branch", code: "LSN-02" },
  { id: "b-ls-3", companyId: "c-lasani", name: "Rawdah Branch", code: "LSN-03" },
  { id: "b-ls-4", companyId: "c-lasani", name: "Farazdaq Branch", code: "LSN-04" },
  { id: "b-pc-1", companyId: "c-peacock", name: "Farazdaq Branch", code: "PCK-01" },
];

const licenseKeys = new Map([[DEMO_LICENSE_KEY, "Preview plan"]]);

// Sample photos live as CDN pointers named after the product id.
const photoPointers = import.meta.glob<{ url: string }>("../../assets/products/*.jpg.asset.json", {
  eager: true,
  import: "default",
});
const photoUrls = new Map(
  Object.entries(photoPointers).map(([path, pointer]) => [
    path.slice(path.lastIndexOf("/") + 1).replace(".jpg.asset.json", ""),
    pointer.url,
  ]),
);

/** Sample coffee-shop menu, shown for Lasani Cafe. */
const menu: Omit<Product, "imageUrl">[] = [
  { id: "p-espresso", name: "Espresso", category: "Hot Coffee", price: 2.5, code: "HC-01" },
  { id: "p-doppio", name: "Double Espresso", category: "Hot Coffee", price: 3.0, code: "HC-02" },
  { id: "p-americano", name: "Americano", category: "Hot Coffee", price: 3.25, code: "HC-03" },
  { id: "p-cappuccino", name: "Cappuccino", category: "Hot Coffee", price: 4.0, code: "HC-04" },
  { id: "p-latte", name: "Caffè Latte", category: "Hot Coffee", price: 4.25, code: "HC-05" },
  { id: "p-flatwhite", name: "Flat White", category: "Hot Coffee", price: 4.25, code: "HC-06" },
  { id: "p-mocha", name: "Mocha", category: "Hot Coffee", price: 4.75, code: "HC-07" },
  {
    id: "p-macchiato",
    name: "Caramel Macchiato",
    category: "Hot Coffee",
    price: 4.95,
    code: "HC-08",
  },
  {
    id: "p-icedamericano",
    name: "Iced Americano",
    category: "Iced Coffee",
    price: 3.75,
    code: "IC-01",
  },
  { id: "p-icedlatte", name: "Iced Latte", category: "Iced Coffee", price: 4.5, code: "IC-02" },
  { id: "p-coldbrew", name: "Cold Brew", category: "Iced Coffee", price: 4.25, code: "IC-03" },
  { id: "p-frappe", name: "Mocha Frappé", category: "Iced Coffee", price: 5.5, code: "IC-04" },
  {
    id: "p-breakfasttea",
    name: "English Breakfast Tea",
    category: "Tea & More",
    price: 3.0,
    code: "TM-01",
  },
  { id: "p-chai", name: "Chai Latte", category: "Tea & More", price: 4.5, code: "TM-02" },
  { id: "p-matcha", name: "Matcha Latte", category: "Tea & More", price: 4.95, code: "TM-03" },
  { id: "p-hotchoc", name: "Hot Chocolate", category: "Tea & More", price: 4.0, code: "TM-04" },
  { id: "p-water", name: "Lasani Water 300ml", category: "Tea & More", price: 1.0, code: "TM-05" },
  { id: "p-croissant", name: "Butter Croissant", category: "Bakery", price: 3.25, code: "BK-01" },
  { id: "p-painchoc", name: "Pain au Chocolat", category: "Bakery", price: 3.75, code: "BK-02" },
  { id: "p-muffin", name: "Blueberry Muffin", category: "Bakery", price: 3.5, code: "BK-03" },
  { id: "p-cinnamon", name: "Cinnamon Roll", category: "Bakery", price: 3.95, code: "BK-04" },
  { id: "p-banana", name: "Banana Bread Slice", category: "Bakery", price: 3.25, code: "BK-05" },
  { id: "p-cookie", name: "Chocolate Chip Cookie", category: "Bakery", price: 2.5, code: "BK-06" },
  { id: "p-toastie", name: "Ham & Cheese Toastie", category: "Food", price: 6.5, code: "FD-01" },
  { id: "p-avotoast", name: "Avocado Toast", category: "Food", price: 7.25, code: "FD-02" },
];

/** Sample restaurant menu, shown for Peacock Restaurant: Indian, Hyderabadi and Chinese dishes, desserts. */
const restaurantMenu: Omit<Product, "imageUrl">[] = [
  { id: "r-samosa", name: "Chicken Samosa", category: "Indian Dishes", price: 3.5, code: "IN-01" },
  {
    id: "r-pakora",
    name: "Vegetable Pakora",
    category: "Indian Dishes",
    price: 3.25,
    code: "IN-02",
  },
  { id: "r-soup", name: "Lentil Soup", category: "Indian Dishes", price: 3.0, code: "IN-03" },
  { id: "r-tikka", name: "Chicken Tikka", category: "Indian Dishes", price: 8.5, code: "IN-04" },
  {
    id: "r-tandoori",
    name: "Tandoori Chicken",
    category: "Indian Dishes",
    price: 9.5,
    code: "IN-05",
  },
  { id: "r-seekh", name: "Seekh Kebab", category: "Indian Dishes", price: 8.0, code: "IN-06" },
  {
    id: "r-mixgrill",
    name: "Mixed Grill Platter",
    category: "Indian Dishes",
    price: 16.5,
    code: "IN-07",
  },
  { id: "r-fish", name: "Grilled Fish", category: "Indian Dishes", price: 12.0, code: "IN-08" },
  {
    id: "r-butterchicken",
    name: "Butter Chicken",
    category: "Indian Dishes",
    price: 10.0,
    code: "IN-09",
  },
  { id: "r-karahi", name: "Chicken Karahi", category: "Indian Dishes", price: 10.5, code: "IN-10" },
  {
    id: "r-roganjosh",
    name: "Mutton Rogan Josh",
    category: "Indian Dishes",
    price: 12.0,
    code: "IN-11",
  },
  {
    id: "r-paneer",
    name: "Paneer Butter Masala",
    category: "Indian Dishes",
    price: 8.5,
    code: "IN-12",
  },
  { id: "r-palak", name: "Palak Paneer", category: "Indian Dishes", price: 8.0, code: "IN-13" },
  { id: "r-daal", name: "Daal Tadka", category: "Indian Dishes", price: 6.0, code: "IN-14" },
  {
    id: "r-chbiryani",
    name: "Hyderabadi Chicken Dum Biryani",
    category: "Hyderabadi Dishes",
    price: 9.5,
    code: "HY-01",
  },
  {
    id: "r-mtbiryani",
    name: "Hyderabadi Mutton Dum Biryani",
    category: "Hyderabadi Dishes",
    price: 12.5,
    code: "HY-02",
  },
  {
    id: "r-haleem",
    name: "Hyderabadi Haleem",
    category: "Hyderabadi Dishes",
    price: 8.0,
    code: "HY-03",
  },
  { id: "r-marag", name: "Marag", category: "Hyderabadi Dishes", price: 6.5, code: "HY-04" },
  { id: "r-lukhmi", name: "Lukhmi", category: "Hyderabadi Dishes", price: 4.0, code: "HY-05" },
  {
    id: "r-pathar",
    name: "Pathar ka Gosht",
    category: "Hyderabadi Dishes",
    price: 13.0,
    code: "HY-06",
  },
  {
    id: "r-dummurgh",
    name: "Dum ka Murgh",
    category: "Hyderabadi Dishes",
    price: 10.5,
    code: "HY-07",
  },
  {
    id: "r-salan",
    name: "Mirchi ka Salan",
    category: "Hyderabadi Dishes",
    price: 5.0,
    code: "HY-08",
  },
  {
    id: "r-baingan",
    name: "Bagara Baingan",
    category: "Hyderabadi Dishes",
    price: 5.5,
    code: "HY-09",
  },
  {
    id: "r-doublemeetha",
    name: "Double ka Meetha",
    category: "Hyderabadi Dishes",
    price: 4.0,
    code: "HY-10",
  },
  {
    id: "r-qubani",
    name: "Qubani ka Meetha",
    category: "Hyderabadi Dishes",
    price: 4.5,
    code: "HY-11",
  },
  {
    id: "r-iranichai",
    name: "Irani Chai",
    category: "Hyderabadi Dishes",
    price: 1.5,
    code: "HY-12",
  },
  {
    id: "r-springroll",
    name: "Vegetable Spring Rolls",
    category: "Chinese",
    price: 4.0,
    code: "CH-01",
  },
  { id: "r-hotsour", name: "Hot & Sour Soup", category: "Chinese", price: 4.0, code: "CH-02" },
  {
    id: "r-manchurian",
    name: "Chicken Manchurian",
    category: "Chinese",
    price: 9.0,
    code: "CH-03",
  },
  { id: "r-chillichicken", name: "Chilli Chicken", category: "Chinese", price: 9.0, code: "CH-04" },
  { id: "r-friedrice", name: "Chicken Fried Rice", category: "Chinese", price: 7.5, code: "CH-05" },
  {
    id: "r-noodles",
    name: "Vegetable Hakka Noodles",
    category: "Chinese",
    price: 7.0,
    code: "CH-06",
  },
  { id: "r-naan", name: "Plain Naan", category: "Bread & Rice", price: 1.0, code: "BR-01" },
  { id: "r-garlicnaan", name: "Garlic Naan", category: "Bread & Rice", price: 1.5, code: "BR-02" },
  { id: "r-rice", name: "Steamed Rice", category: "Bread & Rice", price: 2.5, code: "BR-03" },
  { id: "r-gulab", name: "Gulab Jamun", category: "Desserts", price: 3.5, code: "DS-01" },
  { id: "r-kheer", name: "Kheer", category: "Desserts", price: 3.5, code: "DS-02" },
  { id: "r-rasmalai", name: "Rasmalai", category: "Desserts", price: 4.0, code: "DS-03" },
  { id: "r-gajarhalwa", name: "Gajar ka Halwa", category: "Desserts", price: 4.0, code: "DS-04" },
  { id: "r-kulfi", name: "Pista Kulfi", category: "Desserts", price: 3.0, code: "DS-05" },
  { id: "r-lassi", name: "Mango Lassi", category: "Drinks", price: 3.0, code: "DR-01" },
  { id: "r-lime", name: "Fresh Lime Mint", category: "Drinks", price: 2.75, code: "DR-02" },
  { id: "r-softdrink", name: "Soft Drink", category: "Drinks", price: 1.5, code: "DR-03" },
  { id: "r-water", name: "Peacock Water 300ml", category: "Drinks", price: 1.0, code: "DR-04" },
];

/** Sample item wording for the read-only details popup; real menu text will come from the product API. */
const sampleDetails: Record<string, Required<Pick<Product, "description" | "ingredients">>> = {
  "p-espresso": {
    description: "A small, concentrated coffee with a rich body and a golden crema.",
    ingredients: ["Finely ground coffee", "Water"],
  },
  "p-doppio": {
    description: "Two shots of espresso for a fuller, more intense coffee.",
    ingredients: ["Finely ground coffee", "Water"],
  },
  "p-americano": {
    description: "Espresso lengthened with hot water for a smooth, clean cup.",
    ingredients: ["Espresso", "Hot water"],
  },
  "p-cappuccino": {
    description: "Espresso with steamed milk and a deep cap of soft milk foam.",
    ingredients: ["Espresso", "Milk", "Milk foam"],
  },
  "p-latte": {
    description: "Espresso softened with plenty of steamed milk and a thin layer of foam.",
    ingredients: ["Espresso", "Milk", "Milk foam"],
  },
  "p-flatwhite": {
    description: "A strong espresso base finished with smooth, velvety steamed milk.",
    ingredients: ["Double espresso", "Milk"],
  },
  "p-mocha": {
    description: "A comforting blend of espresso, chocolate and steamed milk.",
    ingredients: ["Espresso", "Chocolate", "Milk", "Milk foam"],
  },
  "p-macchiato": {
    description: "Layered vanilla milk and espresso, finished with caramel.",
    ingredients: ["Espresso", "Milk", "Vanilla syrup", "Caramel sauce"],
  },
  "p-icedamericano": {
    description: "Espresso and cold water served over ice for a crisp finish.",
    ingredients: ["Espresso", "Cold water", "Ice"],
  },
  "p-icedlatte": {
    description: "Chilled milk and espresso poured over ice.",
    ingredients: ["Espresso", "Milk", "Ice"],
  },
  "p-coldbrew": {
    description: "Coffee steeped slowly in cold water for a smooth, rounded taste.",
    ingredients: ["Coarsely ground coffee", "Cold water", "Ice"],
  },
  "p-frappe": {
    description: "A frosty blended coffee with chocolate and milk.",
    ingredients: ["Espresso", "Chocolate", "Milk", "Ice"],
  },
  "p-breakfasttea": {
    description: "A robust black tea brewed hot for a classic breakfast cup.",
    ingredients: ["Black tea leaves", "Water"],
  },
  "p-chai": {
    description: "Spiced tea blended with steamed milk for a warming drink.",
    ingredients: ["Black tea", "Milk", "Cinnamon", "Cardamom", "Ginger", "Cloves"],
  },
  "p-matcha": {
    description: "Stone-ground green tea whisked and combined with steamed milk.",
    ingredients: ["Matcha green tea", "Milk", "Water"],
  },
  "p-hotchoc": {
    description: "Rich chocolate melted into hot milk and topped with soft foam.",
    ingredients: ["Chocolate", "Cocoa", "Milk", "Milk foam"],
  },
  "p-water": {
    description: "A chilled 300 ml bottle of Lasani drinking water.",
    ingredients: ["Drinking water"],
  },
  "p-croissant": {
    description: "A crisp, flaky butter pastry with soft layers inside.",
    ingredients: ["Wheat flour", "Butter", "Yeast", "Milk", "Sugar", "Salt"],
  },
  "p-painchoc": {
    description: "Flaky pastry wrapped around a dark chocolate centre.",
    ingredients: ["Wheat flour", "Butter", "Dark chocolate", "Yeast", "Milk", "Sugar"],
  },
  "p-muffin": {
    description: "A soft baked muffin studded with juicy blueberries.",
    ingredients: ["Wheat flour", "Blueberries", "Egg", "Milk", "Butter", "Sugar"],
  },
  "p-cinnamon": {
    description: "A soft swirled roll filled with cinnamon and finished with sweet icing.",
    ingredients: ["Wheat flour", "Cinnamon", "Butter", "Milk", "Sugar", "Yeast"],
  },
  "p-banana": {
    description: "A moist slice of banana loaf with a gentle vanilla flavour.",
    ingredients: ["Banana", "Wheat flour", "Egg", "Butter", "Sugar", "Vanilla"],
  },
  "p-cookie": {
    description: "A golden cookie with crisp edges and chocolate pieces throughout.",
    ingredients: ["Wheat flour", "Chocolate chips", "Butter", "Brown sugar", "Egg", "Vanilla"],
  },
  "p-toastie": {
    description: "Toasted bread filled with savoury ham and melted cheese.",
    ingredients: ["Bread", "Chicken ham", "Cheese", "Butter"],
  },
  "p-avotoast": {
    description: "Toasted bread topped with seasoned smashed avocado.",
    ingredients: ["Bread", "Avocado", "Lemon", "Olive oil", "Salt", "Black pepper"],
  },
  "r-samosa": {
    description: "Crisp pastry parcels filled with a warmly spiced chicken mixture.",
    ingredients: ["Wheat pastry", "Chicken", "Onion", "Peas", "Coriander", "Spices"],
  },
  "r-pakora": {
    description: "Mixed vegetables coated in seasoned gram flour and fried until crisp.",
    ingredients: ["Gram flour", "Onion", "Potato", "Spinach", "Green chilli", "Spices"],
  },
  "r-soup": {
    description: "A gently spiced lentil soup cooked until smooth and comforting.",
    ingredients: ["Red lentils", "Onion", "Tomato", "Garlic", "Cumin", "Turmeric"],
  },
  "r-tikka": {
    description: "Boneless chicken marinated in yoghurt and spices, then grilled.",
    ingredients: ["Chicken", "Yoghurt", "Ginger", "Garlic", "Lemon", "Tikka spices"],
  },
  "r-tandoori": {
    description: "Chicken marinated in a classic yoghurt and spice mixture and roasted.",
    ingredients: ["Chicken", "Yoghurt", "Ginger", "Garlic", "Lemon", "Tandoori spices"],
  },
  "r-seekh": {
    description: "Minced meat seasoned with herbs and spices, shaped and grilled on skewers.",
    ingredients: ["Minced meat", "Onion", "Coriander", "Green chilli", "Ginger", "Spices"],
  },
  "r-mixgrill": {
    description: "A sharing platter of grilled meats with onions and fresh lemon.",
    ingredients: ["Chicken", "Minced meat", "Yoghurt", "Onion", "Lemon", "Grill spices"],
  },
  "r-fish": {
    description: "Fish fillet seasoned with herbs and spices and cooked on the grill.",
    ingredients: ["Fish", "Lemon", "Garlic", "Coriander", "Oil", "Spices"],
  },
  "r-butterchicken": {
    description: "Grilled chicken simmered in a creamy, mildly spiced tomato sauce.",
    ingredients: ["Chicken", "Tomato", "Butter", "Cream", "Ginger", "Garlic", "Spices"],
  },
  "r-karahi": {
    description: "Chicken cooked over high heat with tomato, ginger and green chilli.",
    ingredients: ["Chicken", "Tomato", "Ginger", "Garlic", "Green chilli", "Coriander", "Spices"],
  },
  "r-roganjosh": {
    description: "Tender mutton braised in a deep, aromatic tomato and spice gravy.",
    ingredients: ["Mutton", "Onion", "Tomato", "Yoghurt", "Ginger", "Garlic", "Kashmiri chilli", "Spices"],
  },
  "r-paneer": {
    description: "Soft paneer cubes in a rich tomato, butter and cream gravy.",
    ingredients: ["Paneer", "Tomato", "Butter", "Cream", "Onion", "Cashew", "Spices"],
  },
  "r-palak": {
    description: "Paneer folded through a gently spiced spinach gravy.",
    ingredients: ["Paneer", "Spinach", "Onion", "Tomato", "Garlic", "Cream", "Spices"],
  },
  "r-daal": {
    description: "Cooked lentils finished with a hot tempering of garlic and cumin.",
    ingredients: ["Lentils", "Onion", "Tomato", "Garlic", "Cumin", "Coriander", "Turmeric"],
  },
  "r-chbiryani": {
    description: "Chicken and fragrant basmati rice layered and slow-cooked on dum.",
    ingredients: ["Chicken", "Basmati rice", "Onion", "Yoghurt", "Mint", "Saffron", "Biryani spices"],
  },
  "r-mtbiryani": {
    description: "Tender mutton and basmati rice layered with herbs and slow-cooked on dum.",
    ingredients: ["Mutton", "Basmati rice", "Onion", "Yoghurt", "Mint", "Saffron", "Biryani spices"],
  },
  "r-haleem": {
    description: "A slow-cooked, hearty blend of meat, wheat and lentils.",
    ingredients: ["Meat", "Wheat", "Lentils", "Onion", "Ginger", "Garlic", "Spices"],
  },
  "r-marag": {
    description: "A light, aromatic Hyderabadi meat broth with gentle spices.",
    ingredients: ["Meat", "Onion", "Ginger", "Garlic", "Coriander", "Black pepper", "Spices"],
  },
  "r-lukhmi": {
    description: "A crisp Hyderabadi pastry with a savoury spiced filling.",
    ingredients: ["Wheat flour", "Minced meat", "Onion", "Coriander", "Green chilli", "Spices"],
  },
  "r-pathar": {
    description: "Thin slices of marinated meat cooked on a hot stone.",
    ingredients: ["Meat", "Raw papaya", "Ginger", "Garlic", "Lemon", "Spices"],
  },
  "r-dummurgh": {
    description: "Chicken slow-cooked in a rich, aromatic Hyderabadi gravy.",
    ingredients: ["Chicken", "Onion", "Yoghurt", "Cashew", "Ginger", "Garlic", "Spices"],
  },
  "r-salan": {
    description: "Green chillies simmered in a tangy sesame and peanut gravy.",
    ingredients: ["Green chilli", "Peanut", "Sesame", "Coconut", "Tamarind", "Onion", "Spices"],
  },
  "r-baingan": {
    description: "Aubergine cooked in a nutty, tangy and gently spiced gravy.",
    ingredients: ["Aubergine", "Peanut", "Sesame", "Coconut", "Tamarind", "Onion", "Spices"],
  },
  "r-doublemeetha": {
    description: "A rich bread pudding with milk, nuts and fragrant cardamom.",
    ingredients: ["Bread", "Milk", "Sugar", "Ghee", "Cardamom", "Almonds", "Pistachio"],
  },
  "r-qubani": {
    description: "Stewed apricots served in a sweet syrup with a creamy topping.",
    ingredients: ["Dried apricot", "Sugar", "Cream", "Cardamom", "Almonds"],
  },
  "r-iranichai": {
    description: "Strong tea slowly brewed and served with milk in the Irani style.",
    ingredients: ["Black tea", "Milk", "Water", "Sugar"],
  },
  "r-springroll": {
    description: "Crisp rolled pastry filled with seasoned shredded vegetables.",
    ingredients: ["Wheat pastry", "Cabbage", "Carrot", "Capsicum", "Spring onion", "Soy sauce"],
  },
  "r-hotsour": {
    description: "A peppery, tangy soup with vegetables and shredded chicken.",
    ingredients: ["Chicken", "Mushroom", "Carrot", "Cabbage", "Vinegar", "Soy sauce", "White pepper"],
  },
  "r-manchurian": {
    description: "Chicken pieces tossed in a savoury garlic, soy and chilli sauce.",
    ingredients: ["Chicken", "Garlic", "Ginger", "Capsicum", "Spring onion", "Soy sauce", "Chilli sauce"],
  },
  "r-chillichicken": {
    description: "Chicken and peppers tossed in a spicy, savoury Indo-Chinese sauce.",
    ingredients: ["Chicken", "Capsicum", "Onion", "Green chilli", "Garlic", "Soy sauce", "Chilli sauce"],
  },
  "r-friedrice": {
    description: "Rice stir-fried with chicken, vegetables and savoury seasonings.",
    ingredients: ["Rice", "Chicken", "Egg", "Carrot", "Peas", "Spring onion", "Soy sauce"],
  },
  "r-noodles": {
    description: "Hakka noodles tossed over high heat with crunchy vegetables.",
    ingredients: ["Noodles", "Cabbage", "Carrot", "Capsicum", "Spring onion", "Garlic", "Soy sauce"],
  },
  "r-naan": {
    description: "A soft, lightly blistered flatbread baked until golden.",
    ingredients: ["Wheat flour", "Yoghurt", "Milk", "Yeast", "Salt"],
  },
  "r-garlicnaan": {
    description: "Soft naan brushed with butter and topped with garlic and coriander.",
    ingredients: ["Wheat flour", "Yoghurt", "Garlic", "Butter", "Coriander", "Yeast"],
  },
  "r-rice": {
    description: "Fluffy long-grain rice steamed until tender.",
    ingredients: ["Basmati rice", "Water", "Salt"],
  },
  "r-gulab": {
    description: "Soft milk dumplings soaked in a warm cardamom syrup.",
    ingredients: ["Milk solids", "Wheat flour", "Sugar", "Cardamom", "Rose water", "Ghee"],
  },
  "r-kheer": {
    description: "Slow-cooked rice pudding flavoured with cardamom and nuts.",
    ingredients: ["Rice", "Milk", "Sugar", "Cardamom", "Almonds", "Pistachio"],
  },
  "r-rasmalai": {
    description: "Soft cheese discs served in chilled, cardamom-flavoured milk.",
    ingredients: ["Milk", "Chenna cheese", "Sugar", "Cardamom", "Saffron", "Pistachio"],
  },
  "r-gajarhalwa": {
    description: "Slow-cooked carrots with milk, ghee and a scattering of nuts.",
    ingredients: ["Carrot", "Milk", "Sugar", "Ghee", "Cardamom", "Almonds"],
  },
  "r-kulfi": {
    description: "Dense, creamy frozen milk dessert with pistachio and cardamom.",
    ingredients: ["Milk", "Sugar", "Pistachio", "Cardamom", "Cream"],
  },
  "r-lassi": {
    description: "A thick, chilled yoghurt drink blended with ripe mango.",
    ingredients: ["Yoghurt", "Mango", "Milk", "Sugar", "Cardamom"],
  },
  "r-lime": {
    description: "Fresh lime and mint served cold for a bright, refreshing drink.",
    ingredients: ["Lime", "Mint", "Water", "Sugar", "Ice"],
  },
  "r-softdrink": {
    description: "A chilled carbonated soft drink served over ice.",
    ingredients: ["Carbonated soft drink", "Ice"],
  },
  "r-water": {
    description: "A chilled 300 ml bottle of Peacock drinking water.",
    ingredients: ["Drinking water"],
  },
};

/** Sample stock per product; anything not listed has 30. A few items are sold out. */
const sampleStock: Record<string, number> = {
  "p-matcha": 0,
  "p-banana": 0,
  "p-cookie": 2,
  "p-cinnamon": 4,
  "p-avotoast": 5,
  "p-croissant": 12,
  "p-muffin": 8,
  "r-fish": 0,
  "r-kheer": 3,
  "r-haleem": 8,
  "r-mixgrill": 6,
};

const withPhotoAndStock = (items: Omit<Product, "imageUrl">[]): Product[] =>
  items.map((item) => {
    const imageUrl = photoUrls.get(item.id);
    const stock = sampleStock[item.id] ?? 30;
    const details = sampleDetails[item.id] ?? {};
    return imageUrl ? { ...item, ...details, stock, imageUrl } : { ...item, ...details, stock };
  });

const cafeProducts = withPhotoAndStock(menu);
/** Sample menu per company; a company not listed gets the coffee-shop menu. */
const productsByCompany = new Map<string, Product[]>([
  ["c-peacock", withPhotoAndStock(restaurantMenu)],
]);

function productsFor(companyId: string): Product[] {
  let list = productsByCompany.get(companyId);
  if (!list) {
    list = cafeProducts.map((product) => ({ ...product }));
    productsByCompany.set(companyId, list);
  }
  return list;
}

/** Sample stock-in matrix; a product not listed adds one to its stock per piece made. */
const sampleStockInRules: Record<string, Omit<StockInRule, "productId">> = {
  "p-breakfasttea": { unit: "Litre", stockPerUnit: 30 },
  "p-chai": { unit: "Litre", stockPerUnit: 30 },
  "r-iranichai": { unit: "Litre", stockPerUnit: 30 },
  "r-lassi": { unit: "Litre", stockPerUnit: 4 },
  "r-lime": { unit: "Litre", stockPerUnit: 4 },
  "r-chbiryani": { unit: "kg", stockPerUnit: 6 },
  "r-mtbiryani": { unit: "kg", stockPerUnit: 6 },
};
/** Stock In units the admin changed in preview mode. */
const stockRuleOverrides = new Map<string, Omit<StockInRule, "productId">>();
const stockInRuleFor = (productId: string): StockInRule => ({
  productId,
  ...(stockRuleOverrides.get(productId) ??
    sampleStockInRules[productId] ?? { unit: "Piece", stockPerUnit: 1 }),
});

/** Stock transactions per company and branch, newest first. In memory only. */
const stockTransactions = new Map<string, StockTransaction[]>();
const stockCounts: Record<StockTransactionType, number> = { stock_in: 0, stock_out: 0 };
const STOCK_PREFIX: Record<StockTransactionType, string> = {
  stock_in: "SIN",
  stock_out: "SOUT",
};

/** Sample offers per company. In memory only; the real ones are the backend's. */
const promotionsByCompany = new Map<string, Promotion[]>([
  [
    "c-peacock",
    [
      { id: "pr-1", name: "Chinese Festival", active: true, rule: { kind: "percent_off", percent: 10, scope: { type: "category", category: "Chinese" } } },
      { id: "pr-2", name: "Water 2 + 1", active: true, rule: { kind: "buy_x_get_y", buy: 2, free: 1, scope: { type: "product", productId: "r-water" } } },
      { id: "pr-5", name: "Chilli Chicken 1 + 1", active: true, rule: { kind: "buy_x_get_y", buy: 1, free: 1, scope: { type: "product", productId: "r-chillichicken" } } },
      { id: "pr-6", name: "Gulab Jamun 2nd Half Price", active: true, rule: { kind: "buy_x_get_y", buy: 1, free: 1, percentOff: 50, scope: { type: "product", productId: "r-gulab" } } },
      { id: "pr-3", name: "Family Meal Saver", active: true, rule: { kind: "amount_off_order", amount: 10, minOrder: 100 } },
    ],
  ],
  [
    "c-lasani",
    [
      { id: "pr-4", name: "Big Order Saver", active: true, rule: { kind: "amount_off_order", amount: 5, minOrder: 50 } },
      { id: "pr-7", name: "Croissant 1 + 1", active: true, rule: { kind: "buy_x_get_y", buy: 1, free: 1, scope: { type: "product", productId: "p-croissant" } } },
      { id: "pr-8", name: "Cappuccino 2nd Half Price", active: true, rule: { kind: "buy_x_get_y", buy: 1, free: 1, percentOff: 50, scope: { type: "product", productId: "p-cappuccino" } } },
    ],
  ],
]);
/** Sample ready-made discounts, the same for every company. The real ones are the backend's. */
const sampleDiscountOptions: DiscountOption[] = [
  { id: "d-family", name: "Family and Friends", type: "percent", value: 20 },
  { id: "d-staff", name: "Staff Meal", type: "percent", value: 50 },
  { id: "d-regular", name: "Regular Guest", type: "amount", value: 5 },
];

function promotionsFor(companyId: string): Promotion[] {
  let list = promotionsByCompany.get(companyId);
  if (!list) {
    list = [];
    promotionsByCompany.set(companyId, list);
  }
  return list;
}

/** Sample staff cards: card number to username. Real cards are known only to the backend. */
export const DEMO_STAFF_CARDS: Record<string, string> = {
  "04C1D2E3F401": "manager",
  "04C1D2E3F402": "cashier",
};

/** Sample customer cards by card number. Real cards are known only to the backend. */
export const DEMO_CUSTOMER_CARDS: Record<string, OrderCustomer> = {
  "04A23B1C5D80": { mobile: "0501234567", name: "Sara Ahmed",
    discountPercent: 10,
    card: { membershipLevel: "Gold", loyaltyPoints: 1250, prepaidBalance: 75 },
  },
  "04B71F2A6C81": { mobile: "0559876543", name: "Omar Khalid",
    discountPercent: 15,
    card: { membershipLevel: "Silver", loyaltyPoints: 320, prepaidBalance: 0 },
  },
};

const DELAY_MS = 250;
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, DELAY_MS));

let created = 0;
const newId = (prefix: string) => `${prefix}-new-${++created}`;

// What the admin manages in preview mode: groups, item order and visibility, discounts, tables
// and customers. All in memory, built from the samples the first time a company asks.
const groupsByCompany = new Map<string, CatalogGroup[]>();
const itemMeta = new Map<string, { active: boolean; sortOrder: number }>();
const discountsByCompany = new Map<string, CatalogDiscount[]>();
const tablesByBranch = new Map<string, CatalogTable[]>();
const customersByCompany = new Map<string, CatalogCustomer[]>();

const platformsByCompany = new Map<string, CatalogPlatform[]>();
const invoiceCounts = new Map<string, number>();
const salesByRequest = new Map<string, Sale>();

/** Sample shifts, kept in memory like the sample sales: one open shift per user in a branch. */
interface DemoShift extends ShiftRecord {
  ownerId: string;
  companyId: string;
}
const demoShifts: DemoShift[] = [];
const shiftOfSale = new Map<string, string>();

/** Sample purchases, kept in memory like the sample sales. */
interface DemoPurchase extends Purchase {
  companyId: string;
  requestId: string;
  cash: { shiftId: string; amount: number }[];
  paidRequests: string[];
}
const demoPurchases: DemoPurchase[] = [];
/** Sample raw materials per company: what a purchase buys, apart from the items the till sells. */
const materialsByCompany = new Map<string, RawMaterial[]>();
function materialsFor(companyId: string): RawMaterial[] {
  let list = materialsByCompany.get(companyId);
  if (!list) {
    list = [["Milk", "Litre"], ["Coffee Beans", "Kg"], ["Sugar", "Kg"], ["Tissue", "Box"], ["Paper Cups", "Carton"]].map(([name, unit], index) => ({ id: `${companyId}-material-${index + 1}`, name: name ?? "", unit: unit ?? "Piece" }));
    materialsByCompany.set(companyId, list);
  }
  return list;
}
/** A chosen file's bytes; older browsers' files have no `arrayBuffer`. */
function fileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("unreadable"));
    reader.readAsArrayBuffer(file);
  });
}
const publicPurchase = ({ companyId: _company, requestId: _request, cash: _cash, paidRequests: _paid, ...purchase }: DemoPurchase): Purchase => purchase;

/** Sample Sales Returns, kept in memory like the sample sales. */
interface DemoReturn extends SaleReturn {
  companyId: string;
  saleId: string;
  shiftId: string;
  requestId: string;
  cashRefund: number;
}
const demoReturns: DemoReturn[] = [];
/** Quantity already returned of a sale's line, by `${saleId}:${lineIndex}`. */
const returnedQuantity = new Map<string, number>();

function returnableFromSale(sale: Sale, branchId: string): ReturnableSale {
  const refunded = demoReturns.filter((row) => row.saleId === sale.id).reduce((sum, row) => sum + Math.round(row.total * 100), 0) / 100;
  return {
    id: sale.id,
    branchId,
    invoiceNumber: sale.invoiceNumber,
    soldAt: sale.soldAt,
    cashierName: sale.cashierName,
    currency: sale.currency,
    ...(sale.customer.name ? { customerName: sale.customer.name } : {}),
    total: sale.total,
    returnedTotal: refunded,
    lines: sale.lines.map((line, index) => ({
      id: `${sale.id}:${index}`,
      name: line.name,
      quantity: line.quantity,
      returnedQuantity: returnedQuantity.get(`${sale.id}:${index}`) ?? 0,
      unitPrice: line.unitPrice,
      lineSubtotal: line.unitPrice * line.quantity,
      lineTotal: line.total,
      vat: 0,
    })),
    payments: sale.payment
      ? [{ id: `${sale.id}:pay`, method: sale.payment.method, name: paymentLabel(sale.payment.platform ?? sale.payment.method), amount: sale.payment.amount, refunded }]
      : [],
  };
}

function branchSales(company: Company, branch: Branch): Sale[] {
  return [...salesByRequest.entries()].filter(([key]) => key.startsWith(`${heldKey(company, branch)}:`)).map(([, sale]) => sale);
}

function shiftWithSales(record: DemoShift): Shift {
  const { ownerId, companyId: _company, ...shift } = record;
  const sales = [...salesByRequest.values()].filter((sale) => shiftOfSale.get(sale.id) === record.id);
  const totals: ShiftTotal[] = [
    { kind: "sales", method: "", platform: "", count: sales.length, amount: sales.reduce((sum, sale) => sum + sale.total, 0) },
    ...sales.flatMap((sale) =>
      sale.payment
        ? [{ kind: "payment" as const, method: sale.payment.method, platform: sale.payment.platform ?? "", count: 1, amount: sale.payment.amount }]
        : [],
    ),
  ];
  const refunds: ShiftTotal[] = demoReturns
    .filter((row) => row.shiftId === record.id && row.cashRefund > 0)
    .map((row) => ({ kind: "refund", method: "cash", platform: "", count: 1, amount: row.cashRefund }));
  const purchases: ShiftTotal[] = demoPurchases
    .flatMap((row) => row.cash)
    .filter((cash) => cash.shiftId === record.id)
    .map((cash) => ({ kind: "purchase", method: "cash", platform: "", count: 1, amount: cash.amount }));
  return buildShift({ ...shift, cashierId: ownerId }, [...(sales.length > 0 ? totals : []), ...refunds, ...purchases]);
}

/** Another cashier's open shift that the signed-in admin or manager may force close. */
function demoForceTarget(session: Session, company: Company, shiftId: string): DemoShift {
  const caller = accountFor(session);
  if (!mayCollect(roleIn(caller, company.id) ?? "")) throw new ApiError("forbidden", "Only an admin or manager can force close a shift.");
  const target = demoShifts.find((shift) => shift.id === shiftId && shift.companyId === company.id && shift.status === "open");
  if (!target) throw new ApiError("shift_not_open", "That shift is no longer open.");
  if (target.ownerId === caller.id || !mayOpenBranch(caller, company.id, target.branchId)) {
    throw new ApiError("forbidden", "That shift can't be force closed by you.");
  }
  return target;
}

function openDemoShift(session: Session, branch: Branch): DemoShift | undefined {
  return demoShifts.find((shift) => shift.status === "open" && shift.ownerId === session.user.id && shift.branchId === branch.id);
}

/** The common delivery platforms, switched off until the admin enables them. */
function platformsFor(companyId: string): CatalogPlatform[] {
  let list = platformsByCompany.get(companyId);
  if (!list) {
    list = [
      { name: "Keeta", logoUrl: keetaLogo.url },
      { name: "Noon", logoUrl: noonLogo.url },
      { name: "HungerStation", logoUrl: hungerstationLogo.url },
      { name: "Jahez", logoUrl: jahezLogo.url },
    ].map((platform, index) => ({ id: newId("pf"), ...platform, sortOrder: index + 1, active: false }));
    platformsByCompany.set(companyId, list);
  }
  return list;
}

function groupsFor(companyId: string): CatalogGroup[] {
  let list = groupsByCompany.get(companyId);
  if (!list) {
    const names = [...new Set(productsFor(companyId).map((product) => product.category))];
    list = names.map((name, index) => ({ id: newId("g"), name, sortOrder: index, active: true }));
    groupsByCompany.set(companyId, list);
  }
  return list;
}

/** Price lists the admin made in this preview; the Default Price List is the menu itself. */
interface DemoPriceList {
  id: string;
  companyId: string;
  name: string;
  prices: Map<string, number>;
}
const demoPriceLists: DemoPriceList[] = [];
/** Each branch's Primary Price List. */
const demoBranchPriceList = new Map<string, string>();
const defaultListId = (companyId: string) => `pl-default-${companyId}`;

/** The menu as one branch sells it: its Primary Price List first, the Default price otherwise. */
function branchMenu(companyId: string, branchId: string): Product[] {
  const list = demoPriceLists.find((item) => item.id === demoBranchPriceList.get(branchId) && item.companyId === companyId);
  return withBranchPrices(menuFor(companyId), list?.prices ?? new Map());
}

/** The menu a cashier sees: active items of active groups, in group then item order. */
function menuFor(companyId: string): Product[] {
  const groups = groupsFor(companyId);
  return productsFor(companyId)
    .flatMap((product, index) => {
      const group = groups.find((item) => item.name === product.category);
      const meta = itemMeta.get(product.id);
      if (!group?.active || meta?.active === false) return [];
      return [{ product, group: group.sortOrder, order: meta?.sortOrder ?? index }];
    })
    .sort((a, b) => a.group - b.group || a.order - b.order)
    .map((entry) => entry.product);
}

function discountsFor(companyId: string): CatalogDiscount[] {
  let list = discountsByCompany.get(companyId);
  if (!list) {
    list = sampleDiscountOptions.map((option) => ({ ...option, active: true }));
    discountsByCompany.set(companyId, list);
  }
  return list;
}

function tablesFor(branch: Branch): CatalogTable[] {
  let list = tablesByBranch.get(branch.id);
  if (!list) {
    list = Array.from({ length: 12 }, (_, index) => ({
      id: `${branch.id}-t${index + 1}`,
      name: `Table ${index + 1}`,
      sortOrder: index,
      active: true,
    }));
    tablesByBranch.set(branch.id, list);
  }
  return list;
}

function customersFor(companyId: string): CatalogCustomer[] {
  let list = customersByCompany.get(companyId);
  if (!list) {
    list = Object.entries(DEMO_CUSTOMER_CARDS).map(([cardNumber, customer]) => ({
      id: newId("cu"),
      name: customer.name,
      mobile: customer.mobile,
      cardNumber,
      discountPercent: customer.discountPercent ?? 0,
      membershipLevel: customer.card?.membershipLevel ?? "",
      loyaltyPoints: customer.card?.loyaltyPoints ?? 0,
      prepaidBalance: customer.card?.prepaidBalance ?? 0,
      active: true,
    }));
    customersByCompany.set(companyId, list);
  }
  return list;
}

function toCatalogItem(companyId: string, product: Product, index: number): CatalogItem {
  const rule = stockInRuleFor(product.id);
  const meta = itemMeta.get(product.id);
  return {
    id: product.id,
    name: product.name,
    groupId: groupsFor(companyId).find((group) => group.name === product.category)?.id ?? "",
    code: product.code ?? "",
    price: product.price,
    isIncludeVat: product.isIncludeVat ?? true,
    ...(product.imageUrl ? { imageUrl: product.imageUrl } : {}),
    description: product.description ?? "",
    ingredients: [...(product.ingredients ?? [])],
    trackStock: product.stock !== undefined,
    stockUnit: rule.unit,
    stockPerUnit: rule.stockPerUnit,
    sortOrder: meta?.sortOrder ?? index,
    active: meta?.active ?? true,
    variantItem: product.variantItem ?? "",
    variantItemAr: "",
    variantName: product.variantName ?? "",
    variantSort: index,
    ...(product.stock === undefined ? {} : { stock: product.stock }),
  };
}

/** Finds the entry being changed, or refuses when it isn't this company's. */
function existing<T extends { id: string }>(list: T[], id: string): T {
  const found = list.find((item) => item.id === id);
  if (!found) throw new ApiError("forbidden", "That entry doesn't belong to this company.");
  return found;
}

function requireFreeName(list: { id: string; name: string }[], id: string | null, name: string) {
  const wanted = name.trim().toLowerCase();
  if (list.some((item) => item.id !== id && item.name.trim().toLowerCase() === wanted)) {
    throw new ApiError("duplicate", "That name is already in use.");
  }
}

/** Held orders per company and branch. In memory only; gone on reload. */
const heldOrders = new Map<string, HeldOrder[]>();
/** Who put each held order on hold, by held order id. */
const heldOwners = new Map<string, string>();

/** System settings per company and branch; a branch with none saved uses the defaults. */
const settingsByBranch = new Map<string, SystemSettings>();
let heldCount = 0;
const heldKey = (company: Company, branch: Branch) => `${company.id}:${branch.id}`;

const normalizeUsername = (value: string) => value.trim().toLowerCase();
const normalizeKey = (value: string) => value.trim().toUpperCase();

function accountFor(session: Session): DemoAccount {
  const account = accounts.find((a) => a.id === session.user.id && a.active);
  if (!account) throw new ApiError("session_expired", "The session has expired.");
  return account;
}

function roleIn(account: DemoAccount, companyId: string): UserRole | null {
  return account.memberships.find((m) => m.companyId === companyId)?.role ?? null;
}

/** Permissions: this account's role and ticked screens in a company. */
function accessIn(account: DemoAccount, companyId: string): ScreenAccess {
  const membership = account.memberships.find((m) => m.companyId === companyId);
  return { role: membership?.role ?? null, hiddenScreens: membership?.hiddenScreens, extraScreens: membership?.extraScreens };
}

function requireCatalogKind(session: Session, company: Company, kind: string): DemoAccount {
  const account = accountFor(session);
  if (!mayManageCatalog(kind, accessIn(account, company.id))) throw new ApiError("forbidden", "You don't have permission for that.");
  return account;
}

function publicReturn({ companyId: _company, saleId: _sale, shiftId: _shift, requestId: _request, cashRefund: _cash, ...row }: DemoReturn): SaleReturn {
  return row;
}

function requirePriceLists(session: Session, company: Company): DemoAccount {
  const account = accountFor(session);
  if (!mayOpen("priceLists", accessIn(account, company.id))) throw new ApiError("forbidden", "You don't have permission for that.");
  return account;
}

function requireAdmin(session: Session, company: Company): DemoAccount {
  const account = accountFor(session);
  if (roleIn(account, company.id) !== "admin") {
    throw new ApiError("forbidden", "Only an admin can manage users.");
  }
  return account;
}

function assignedBranchIds(account: DemoAccount, companyId: string): string[] {
  return account.memberships.find((m) => m.companyId === companyId)?.branchIds ?? [];
}

/** Supabase already decided which branches a linked preview user was given. */
function mayOpenBranch(account: DemoAccount, companyId: string, branchId: string): boolean {
  if (disabledBranchIds.has(branchId)) return false;
  const role = roleIn(account, companyId);
  if (account.external) return role !== null;
  return canOpenBranch(role, assignedBranchIds(account, companyId), branchId);
}

function toManagedBranch(branch: Branch): ManagedBranch {
  const adsUrl = settingsByBranch.get(`${branch.companyId}:${branch.id}`)?.adsUrl;
  return {
    ...branch,
    ...(adsUrl ? { adsUrl } : {}),
    active: !disabledBranchIds.has(branch.id),
    userIds: accounts
      .filter(
        (a) =>
          roleIn(a, branch.companyId) !== "admin" &&
          assignedBranchIds(a, branch.companyId).includes(branch.id),
      )
      .map((a) => a.id),
  };
}

function demoBranch(company: Company, branchId: string): Branch {
  const branch = branches.find((b) => b.id === branchId && b.companyId === company.id);
  if (!branch) throw new ApiError("forbidden", "That branch doesn't belong to this company.");
  return branch;
}

function applyBranchInput(branch: Branch, input: BranchInput) {
  const details = trimmedBranchInput(input);
  branch.name = details.name;
  if (details.code) branch.code = details.code;
  else delete branch.code;
  if (details.address) branch.address = details.address;
  else delete branch.address;
}

function requireBranchAccess(session: Session, company: Company, branch: Branch) {
  const account = accountFor(session);
  const known = branches.some((b) => b.id === branch.id && b.companyId === company.id);
  if (!known || !mayOpenBranch(account, company.id, branch.id)) {
    throw new ApiError("forbidden", "You don't have access to that branch.");
  }
}

function requireStockAccess(session: Session, company: Company, branch: Branch): DemoAccount {
  requireBranchAccess(session, company, branch);
  const account = accountFor(session);
  if (!mayOpen("stock", accessIn(account, company.id))) {
    throw new ApiError("forbidden", "You don't have permission to manage stock.");
  }
  return account;
}

function requirePurchaseAccess(session: Session, company: Company, branch: Branch): DemoAccount {
  requireBranchAccess(session, company, branch);
  const account = accountFor(session);
  if (!mayOpen("purchases", accessIn(account, company.id))) throw new ApiError("forbidden", "You don't have permission for that.");
  return account;
}

/** The branch's open shifts as cash boxes, with what each should hold now. */
function demoCashBoxes(company: Company, branch: Branch): PurchaseCashBox[] {
  return demoShifts
    .filter((shift) => shift.companyId === company.id && shift.branchId === branch.id && shift.status === "open")
    .map((shift) => {
      const built = shiftWithSales(shift);
      return { shiftId: built.id, cashierName: built.cashierName, cash: built.expectedCash };
    });
}

function recordStock(
  company: Company,
  branch: Branch,
  account: DemoAccount,
  type: StockTransactionType,
  details: Pick<StockTransaction, "lines" | "stockChange" | "stockAfter"> & { reason?: string; note?: string },
): StockTransaction {
  const { reason, note, ...rest } = details;
  const transaction: StockTransaction = {
    id: newId("st"),
    reference: `${STOCK_PREFIX[type]}-${String(++stockCounts[type]).padStart(4, "0")}`,
    type,
    ...rest,
    ...(reason ? { reason } : {}),
    ...(note?.trim() ? { note: note.trim() } : {}),
    createdAt: new Date().toISOString(),
    createdBy: account.displayName,
  };
  const key = heldKey(company, branch);
  stockTransactions.set(key, [transaction, ...(stockTransactions.get(key) ?? [])]);
  return transaction;
}

/** Changes a product's stock and returns the product with its new stock. */
function changeStock(company: Company, productId: string, delta: number): Product {
  const list = productsFor(company.id);
  const index = list.findIndex((product) => product.id === productId);
  const product = list[index];
  if (!product) throw new ApiError("server", "That item is not on the menu.");
  const stock = (product.stock ?? 0) + delta;
  if (delta < 0 && stock < 0) throw new ApiError("insufficient_stock", "Not enough stock.");
  const next = { ...product, stock };
  list[index] = next;
  return next;
}

function requireFreeUsername(username: string) {
  if (accounts.some((a) => a.username === normalizeUsername(username))) {
    throw new ApiError("username_taken", "That username is already in use.");
  }
}

/** Sample cash collection codes, in memory only. */
const demoCodes = new Map<string, { secret: string; confirmed: boolean; lastStep: number }>();

/** An admin or manager sets up their own code; the company's admin sets up any admin's or manager's. */
function demoCodeTarget(session: Session, company: Company, userId: string): DemoAccount {
  const caller = accountFor(session);
  if (userId !== caller.id) requireAdmin(session, company);
  const account = accounts.find((a) => a.id === userId && (!a.systemAdmin || a.id === caller.id));
  if (!account || !mayCollect(roleIn(account, company.id) ?? "")) {
    throw new ApiError("forbidden", "That user can't collect cash.");
  }
  return account;
}

function toStaff(account: DemoAccount, companyId: string): StaffUser {
  return {
    id: account.id,
    username: account.username,
    displayName: account.displayName,
    role: roleIn(account, companyId) ?? "cashier",
    active: account.active,
    branchIds: roleIn(account, companyId) === "admin" ? [] : [...assignedBranchIds(account, companyId)],
    hiddenScreens: [...(accessIn(account, companyId).hiddenScreens ?? [])],
    extraScreens: [...(accessIn(account, companyId).extraScreens ?? [])],
  };
}

function toCompanyAdmin(account: DemoAccount): CompanyAdmin {
  return {
    id: account.id,
    username: account.username,
    displayName: account.displayName,
    active: account.active,
    companyIds: account.memberships.filter((m) => m.role === "admin").map((m) => m.companyId),
  };
}

function toSession(account: DemoAccount): Session {
  return {
    user: {
      id: account.id,
      username: account.username,
      displayName: account.displayName,
      ...(account.systemAdmin ? { systemAdmin: true } : {}),
    },
    credential: null,
  };
}

function checkLicense(key: string) {
  const plan = licenseKeys.get(normalizeKey(key));
  if (!plan) throw new ApiError("invalid_license", "The license key is not valid.");
  return { key: normalizeKey(key), plan };
}

/**
 * Gives a real Supabase user access to the explicitly configured sample POS data. This is a
 * data-source adapter, not an error fallback: real sign-in and company access stay in Supabase.
 */
export function linkExternalPreviewCompanies(session: Session, companyList: Company[]) {
  let account = accounts.find((item) => item.id === session.user.id && item.external);
  if (!account) {
    account = {
      id: session.user.id,
      username: session.user.username,
      password: "",
      displayName: session.user.displayName,
      active: true,
      memberships: [],
      external: true,
    };
    accounts.push(account);
  }
  account.displayName = session.user.displayName;
  account.memberships = companyList.flatMap((company) =>
    company.role ? [{ companyId: company.id, role: company.role }] : [],
  );

  for (const company of companyList) {
    if (!companies.some((item) => item.id === company.id)) {
      companies.push({
        id: company.id,
        name: company.name,
        ...(company.code ? { code: company.code } : {}),
        ...(company.logoUrl ? { logoUrl: company.logoUrl } : {}),
      });
    }
    if (!productsByCompany.has(company.id)) {
      const restaurant = company.code === "PCK" || company.name === "Peacock Restaurant";
      productsByCompany.set(
        company.id,
        restaurant ? withPhotoAndStock(restaurantMenu) : cafeProducts.map((product) => ({ ...product })),
      );
    }
    if (!promotionsByCompany.has(company.id)) {
      const source = company.code === "PCK" || company.name === "Peacock Restaurant" ? "c-peacock" : "c-lasani";
      promotionsByCompany.set(company.id, promotionsFor(source).map((promotion) => ({ ...promotion })));
    }
  }
}

export function linkExternalPreviewBranches(_session: Session, _company: Company, branchList: Branch[]) {
  for (const branch of branchList) {
    if (!branches.some((item) => item.id === branch.id)) branches.push({ ...branch });
  }
}

const OPTIONAL_COMPANY_DETAILS = [
  "businessType",
  "registrationNumber",
  "vatRegistrationNumber",
  "vatRegistrationName",
  "email",
  "phone",
  "address",
  "city",
  "country",
] as const;

function applyDemoCompanyDetails(record: Omit<Company, "role">, input: CompanyDetailsInput) {
  const details = trimmedCompanyDetails(input);
  record.name = details.name;
  for (const key of OPTIONAL_COMPANY_DETAILS) {
    const value = details[key];
    if (value) record[key] = value;
    else delete record[key];
  }
}

let demoBranding: SystemBranding = defaultBranding;

/** The role comes from the sample account, never from what the caller's session claims. */
function requireSystemAdmin(session: Session): DemoAccount {
  const account = accountFor(session);
  if (!account.systemAdmin) throw new ApiError("forbidden", "Only the system admin can do that.");
  return account;
}

function confirmedCompany(companyId: string, confirmName: string) {
  const company = companies.find((c) => c.id === companyId);
  if (!company || !dangerConfirmed(confirmName, company.name)) {
    throw new ApiError("forbidden", "The company name does not match.");
  }
  return company;
}

const companySales = (companyId: string) =>
  [...salesByRequest.keys()].filter((key) => key.startsWith(`${companyId}:`));

export const demoApi: PosApi = {
  async getBranding() {
    return demoBranding;
  },

  async saveBranding(session, input) {
    await pause();
    requireSystemAdmin(session);
    if (Object.keys(brandingProblems(input)).length > 0) throw new ApiError("server", "Invalid look.");
    const logoUrl = input.logo === undefined ? demoBranding.logoUrl : (input.logo ?? undefined);
    demoBranding = normalizeBranding({
      name: input.name,
      theme: input.theme,
      primaryColor: input.primaryColor,
      logoUrl,
      webSaleOff: demoBranding.webSaleOff,
    });
    return demoBranding;
  },

  async saveWebSale(session, enabled) {
    await pause();
    requireSystemAdmin(session);
    const { webSaleOff: _was, ...rest } = demoBranding;
    demoBranding = enabled ? rest : { ...rest, webSaleOff: true };
    return demoBranding;
  },

  async addCompany(session, input) {
    await pause();
    const account = requireSystemAdmin(session);
    if (Object.keys(newCompanyProblems(input)).length > 0) throw new ApiError("server", "Company details are missing.");
    const key = normalizeKey(input.licenseKey);
    // A key works once, for one company or one branch.
    if (!unusedBranchKeys.has(key)) throw new ApiError("invalid_license", "The license key is not valid.");
    unusedBranchKeys.delete(key);
    const company = { id: newId("c"), name: input.name.trim() };
    companies.push(company);
    const address = input.address.trim();
    branches.push({
      id: newId("b"),
      companyId: company.id,
      name: input.branchName.trim(),
      ...(address ? { address } : {}),
    });
    account.memberships.push({ companyId: company.id, role: "admin" });
    return { ...company, role: "admin" };
  },

  async listPriceLists(session, company) {
    await pause();
    requirePriceLists(session, company);
    return {
      lists: [
        { id: defaultListId(company.id), name: DEFAULT_PRICE_LIST_NAME, isDefault: true, items: productsFor(company.id).length },
        ...demoPriceLists
          .filter((list) => list.companyId === company.id)
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((list) => ({ id: list.id, name: list.name, isDefault: false, items: list.prices.size })),
      ],
      branches: branches
        .filter((branch) => branch.companyId === company.id)
        .map((branch) => ({ branchId: branch.id, branchName: branch.name, priceListId: demoBranchPriceList.get(branch.id) ?? null })),
      groups: groupsFor(company.id).filter((group) => group.active).map((group) => ({ id: group.id, name: group.name })),
    };
  },

  async savePriceList(session, company, input) {
    await pause();
    requirePriceLists(session, company);
    const own = demoPriceLists.filter((list) => list.companyId === company.id);
    const names = [{ id: defaultListId(company.id), name: DEFAULT_PRICE_LIST_NAME }, ...own];
    if (priceListNameProblem(input.name, names, input.id)) throw new ApiError("duplicate", "That name is already in use.");
    const name = input.name.trim();
    if (input.id) {
      const list = own.find((item) => item.id === input.id);
      if (!list) throw new ApiError("forbidden", "That price list can't be changed.");
      list.name = name;
      return { id: list.id, name, isDefault: false, items: list.prices.size };
    }
    const list: DemoPriceList = { id: newId("pl"), companyId: company.id, name, prices: new Map() };
    demoPriceLists.push(list);
    return { id: list.id, name, isDefault: false, items: 0 };
  },

  async deletePriceList(session, company, listId) {
    await pause();
    requirePriceLists(session, company);
    const index = demoPriceLists.findIndex((list) => list.id === listId && list.companyId === company.id);
    if (index < 0) throw new ApiError("forbidden", "The Default Price List can't be deleted.");
    demoPriceLists.splice(index, 1);
    // Its branches go back to the Default prices.
    for (const [branchId, chosen] of demoBranchPriceList) if (chosen === listId) demoBranchPriceList.delete(branchId);
  },

  async listPriceListItems(session, company, listId, filter) {
    await pause();
    requirePriceLists(session, company);
    const list = demoPriceLists.find((item) => item.id === listId && item.companyId === company.id);
    if (!list && listId !== defaultListId(company.id)) throw new ApiError("forbidden", "That price list doesn't belong to this company.");
    const group = filter.groupId ? groupsFor(company.id).find((item) => item.id === filter.groupId)?.name : undefined;
    const text = filter.search.trim().toLowerCase();
    const matching = productsFor(company.id)
      .filter((product) => !list || list.prices.has(product.id))
      .filter((product) => !filter.groupId || product.category === group)
      .filter((product) => !text || product.name.toLowerCase().includes(text) || (product.code ?? "").toLowerCase().startsWith(text))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      total: matching.length,
      items: matching.slice(0, PRICE_LIST_PAGE).map((product) => ({
        productId: product.id,
        name: product.name,
        code: product.code ?? "",
        group: product.category,
        defaultPrice: product.price,
        price: branchPrice(product.price, list?.prices.get(product.id)),
      })),
    };
  },

  async addPriceListItems(session, company, listId, choice) {
    await pause();
    requirePriceLists(session, company);
    const list = demoPriceLists.find((item) => item.id === listId && item.companyId === company.id);
    if (!list) throw new ApiError("forbidden", "Items are added to your own price lists only.");
    const group = choice.kind === "group" ? groupsFor(company.id).find((item) => item.id === choice.groupId)?.name : undefined;
    let added = 0;
    for (const product of productsFor(company.id)) {
      if (choice.kind === "group" && product.category !== group) continue;
      if (choice.kind === "item" && product.id !== choice.productId) continue;
      // An item already in the list keeps the price it has there.
      if (list.prices.has(product.id)) continue;
      list.prices.set(product.id, product.price);
      added += 1;
    }
    return added;
  },

  async setPriceListPrice(session, company, listId, productId, price) {
    await pause();
    requirePriceLists(session, company);
    if (priceProblem(price)) throw new ApiError("server", "Enter a price of 0 or more.");
    const product = productsFor(company.id).find((item) => item.id === productId);
    if (!product) throw new ApiError("forbidden", "That item doesn't belong to this company.");
    if (listId === defaultListId(company.id)) {
      product.price = price;
      return;
    }
    const list = demoPriceLists.find((item) => item.id === listId && item.companyId === company.id);
    if (!list?.prices.has(productId)) throw new ApiError("forbidden", "That item isn't in this price list.");
    list.prices.set(productId, price);
  },

  async removePriceListItem(session, company, listId, productId) {
    await pause();
    requirePriceLists(session, company);
    const list = demoPriceLists.find((item) => item.id === listId && item.companyId === company.id);
    if (!list) throw new ApiError("forbidden", "Items of the Default Price List can't be removed.");
    list.prices.delete(productId);
  },

  async setBranchPriceList(session, company, branchId, listId) {
    await pause();
    requirePriceLists(session, company);
    demoBranch(company, branchId);
    if (listId === null) {
      demoBranchPriceList.delete(branchId);
      return;
    }
    if (!demoPriceLists.some((list) => list.id === listId && list.companyId === company.id)) {
      throw new ApiError("forbidden", "Choose one of this company's own price lists.");
    }
    demoBranchPriceList.set(branchId, listId);
  },

  async listCompanyAdmins(session) {
    await pause();
    requireSystemAdmin(session);
    return accounts.filter((a) => !a.systemAdmin && a.memberships.some((m) => m.role === "admin")).map(toCompanyAdmin);
  },

  async setAdminCompanies(session, userId, companyIds) {
    await pause();
    requireSystemAdmin(session);
    const wanted = [...new Set(companyIds)];
    if (adminCompaniesProblem(wanted)) throw new ApiError("no_company", "An admin needs at least one company.");
    const account = accounts.find((a) => a.id === userId && !a.systemAdmin && a.memberships.some((m) => m.role === "admin"));
    if (!account || wanted.some((id) => !companies.some((c) => c.id === id))) {
      throw new ApiError("forbidden", "That admin can't be changed.");
    }
    // Other roles the person holds elsewhere stay; only the companies they are the admin of change.
    account.memberships = [
      ...account.memberships.filter((m) => m.role !== "admin" && !wanted.includes(m.companyId)),
      ...wanted.map((companyId) => ({ companyId, role: "admin" as const })),
    ];
    return toCompanyAdmin(account);
  },

  async listSystemCompanies(session) {
    await pause();
    requireSystemAdmin(session);
    return companies.map((company) => ({
      id: company.id,
      name: company.name,
      branches: branches.filter((b) => b.companyId === company.id).length,
      items: productsFor(company.id).length,
      sales: companySales(company.id).length,
      ...(company.code ? { code: company.code } : {}),
    }));
  },

  async deleteMasterData(session, companyId, confirmName) {
    await pause();
    requireSystemAdmin(session);
    confirmedCompany(companyId, confirmName);
    const companyBranches = branches.filter((b) => b.companyId === companyId);
    const ofCompany = <T,>(map: Map<string, T[]>) =>
      [...map.entries()].filter(([key]) => key.startsWith(`${companyId}:`));
    const deleted = {
      groups: groupsFor(companyId).length,
      items: productsFor(companyId).length,
      discounts: discountsFor(companyId).length,
      offers: promotionsFor(companyId).length,
      tables: companyBranches.reduce((sum, b) => sum + tablesFor(b).length, 0),
      customers: customersFor(companyId).length,
      held_orders: ofCompany(heldOrders).reduce((sum, [, list]) => sum + list.length, 0),
      stock_transactions: ofCompany(stockTransactions).reduce((sum, [, list]) => sum + list.length, 0),
    };
    // Empty lists stay in place so the samples are never built again for this company.
    productsByCompany.set(companyId, []);
    groupsByCompany.set(companyId, []);
    discountsByCompany.set(companyId, []);
    promotionsByCompany.set(companyId, []);
    customersByCompany.set(companyId, []);
    for (const b of companyBranches) tablesByBranch.set(b.id, []);
    for (const [key] of ofCompany(heldOrders)) heldOrders.set(key, []);
    for (const [key] of ofCompany(stockTransactions)) stockTransactions.set(key, []);
    return deleted;
  },

  async resetInvoiceNumbers(session, companyId, confirmName, deleteSales) {
    await pause();
    requireSystemAdmin(session);
    confirmedCompany(companyId, confirmName);
    const keys = companySales(companyId);
    if (keys.length > 0 && !deleteSales) {
      throw new ApiError("sales_exist", "This company has saved sales.");
    }
    for (const key of keys) salesByRequest.delete(key);
    for (const key of [...invoiceCounts.keys()]) {
      if (key.startsWith(`${companyId}:`)) invoiceCounts.delete(key);
    }
    return { sales: keys.length };
  },

  async changeOwnPassword(session, password) {
    await pause();
    const account = accountFor(session);
    if (passwordError(password)) throw new ApiError("server", "Invalid password.");
    account.password = password;
  },

  async login(username, password) {
    await pause();
    const account = accounts.find(
      (a) =>
        !a.external &&
        a.active &&
        a.username === normalizeUsername(username) &&
        a.password === password,
    );
    if (!account) {
      throw new ApiError("invalid_credentials", "The username or password is incorrect.");
    }
    return toSession(account);
  },

  async loginWithCard(cardNumber) {
    await pause();
    const username = DEMO_STAFF_CARDS[normalizeCardNumber(cardNumber)];
    // A disabled user's card is refused the same way as an unknown one.
    const account = accounts.find((a) => a.active && a.username === username);
    if (!account) throw new ApiError("unknown_staff_card", "That card is not registered to a user.");
    return toSession(account);
  },

  async listCompanies(session) {
    await pause();
    const account = accountFor(session);
    return account.memberships.flatMap((m) => {
      const company = companies.find((c) => c.id === m.companyId);
      return company
        ? [{ ...company, role: m.role, ...(m.hiddenScreens?.length ? { hiddenScreens: [...m.hiddenScreens] } : {}), ...(m.extraScreens?.length ? { extraScreens: [...m.extraScreens] } : {}) }]
        : [];
    });
  },

  async listBranches(session, companyId) {
    await pause();
    const account = accountFor(session);
    if (!roleIn(account, companyId)) return [];
    return branches
      .filter((b) => b.companyId === companyId && mayOpenBranch(account, companyId, b.id))
      .map((b) => ({ ...b }));
  },

  async listManagedBranches(session, company) {
    await pause();
    requireAdmin(session, company);
    return branches.filter((b) => b.companyId === company.id).map(toManagedBranch);
  },

  async createBranch(session, company, input, licenseKey) {
    await pause();
    requireAdmin(session, company);
    const problems = branchProblems(input, licenseKey);
    if (problems.name || problems.licenseKey) throw new ApiError("server", "Branch details are missing.");
    const key = normalizeKey(licenseKey);
    // A branch key works once; the signup key and already used keys are refused.
    if (!unusedBranchKeys.has(key)) {
      throw new ApiError("invalid_license", "The license key is not valid.");
    }
    unusedBranchKeys.delete(key);
    const branch: Branch = { id: newId("b"), companyId: company.id, name: "" };
    applyBranchInput(branch, input);
    branches.push(branch);
    return toManagedBranch(branch);
  },

  async updateBranch(session, company, branchId, input) {
    await pause();
    requireAdmin(session, company);
    const branch = demoBranch(company, branchId);
    const problems = branchProblems(input);
    if (problems.name) throw new ApiError("server", "Enter the branch name.");
    if (problems.adsUrl) throw new ApiError("server", problems.adsUrl);
    applyBranchInput(branch, input);
    if (input.adsUrl !== undefined) {
      // The ads link is written here only; the branch's other settings stay as they are.
      const key = `${company.id}:${branch.id}`;
      const { adsUrl: _before, ...rest } = settingsByBranch.get(key) ?? DEFAULT_SETTINGS;
      const next = adsLink(input.adsUrl);
      settingsByBranch.set(key, next ? { ...rest, adsUrl: next } : rest);
    }
    if (input.active) disabledBranchIds.delete(branch.id);
    else disabledBranchIds.add(branch.id);
    return toManagedBranch(branch);
  },

  async setBranchUsers(session, company, branchId, userIds) {
    await pause();
    requireAdmin(session, company);
    const branch = demoBranch(company, branchId);
    const members = accounts.filter((a) => roleIn(a, company.id));
    if (userIds.some((id) => !members.some((a) => a.id === id))) {
      throw new ApiError("forbidden", "That user doesn't belong to this company.");
    }
    for (const account of members) {
      const membership = account.memberships.find((m) => m.companyId === company.id);
      if (!membership || membership.role === "admin") continue;
      const others = (membership.branchIds ?? []).filter((id) => id !== branch.id);
      membership.branchIds = userIds.includes(account.id) ? [...others, branch.id] : others;
    }
    return toManagedBranch(branch);
  },

  // The sample data has no mobile app, so no device ever asks to sell here.
  async listBranchDevices(session, company) {
    await pause();
    requireAdmin(session, company);
    return [];
  },

  async decideBranchDevice(session, company) {
    await pause();
    requireAdmin(session, company);
    throw new ApiError("forbidden", "That device is no longer waiting.");
  },

  async applyContext(session, company, branch) {
    await pause();
    requireBranchAccess(session, company, branch);
  },

  async getCompanyDetails(session, company) {
    await pause();
    requireAdmin(session, company);
    const record = companies.find((item) => item.id === company.id);
    if (!record) throw new ApiError("not_found", "That company doesn't exist.");
    return { ...record, role: "admin" };
  },

  async updateCompanyDetails(session, company, input) {
    await pause();
    requireAdmin(session, company);
    const record = companies.find((item) => item.id === company.id);
    if (!record) throw new ApiError("not_found", "That company doesn't exist.");
    if (!input.name.trim() || !input.businessType.trim()) {
      throw new ApiError("server", "Company name and business type are required.");
    }
    applyDemoCompanyDetails(record, input);
    return { ...record, role: "admin" };
  },

  async uploadCompanyLogo(session, company, logo) {
    await pause();
    requireAdmin(session, company);
    const record = companies.find((item) => item.id === company.id);
    if (!record) throw new ApiError("not_found", "That company doesn't exist.");
    const problem = companyLogoProblem(logo);
    if (problem) throw new ApiError("invalid_logo", problem);
    record.logoUrl = URL.createObjectURL(logo);
    return { ...record, role: "admin" };
  },

  async listProducts(session, company, branch) {
    await pause();
    const account = accountFor(session);
    const known = branches.some((b) => b.id === branch.id && b.companyId === company.id);
    if (!known || !mayOpenBranch(account, company.id, branch.id)) return [];
    return branchMenu(company.id, branch.id);
  },

  async verifyLicense(key) {
    await pause();
    return checkLicense(key);
  },

  async register(input) {
    await pause();
    checkLicense(input.licenseKey);
    requireFreeUsername(input.admin.username);

    const companyId = newId("c");
    companies.push({ id: companyId, name: input.company.name.trim() });
    const address = [input.company.address, input.company.city, input.company.country]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(", ");
    branches.push({
      id: newId("b"),
      companyId,
      name: input.company.branchName.trim(),
      ...(address ? { address } : {}),
    });
    const account: DemoAccount = {
      id: newId("u"),
      username: normalizeUsername(input.admin.username),
      password: input.admin.password,
      displayName: input.owner.fullName.trim(),
      active: true,
      memberships: [{ companyId, role: "admin" }],
    };
    accounts.push(account);
    return toSession(account);
  },

  async getSettings(session, company, branch) {
    await pause();
    requireBranchAccess(session, company, branch);
    const saved = settingsByBranch.get(heldKey(company, branch)) ?? DEFAULT_SETTINGS;
    return { ...saved, ...(saved.printing ? { printing: structuredClone(saved.printing) } : {}) };
  },

  async saveSettings(session, company, branch, settings) {
    await pause();
    requireAdmin(session, company);
    demoBranch(company, branch.id);
    // The ads link is set on Branches only: whatever the till sends, the saved link stays.
    const { adsUrl: _sent, ...sent } = normalizeSettings(settings);
    const kept = settingsByBranch.get(heldKey(company, branch))?.adsUrl;
    const saved: SystemSettings = kept ? { ...sent, adsUrl: kept } : sent;
    settingsByBranch.set(heldKey(company, branch), saved);
    return structuredClone(saved);
  },

  async listTables(session, company, branch) {
    await pause();
    if (!roleIn(accountFor(session), company.id) || branch.companyId !== company.id) {
      throw new ApiError("forbidden", "You don't have access to that branch.");
    }
    return tablesFor(branch)
      .filter((table) => table.active)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((table) => ({ id: table.id, name: table.name }));
  },

  async listDiscountOptions(session, company) {
    await pause();
    if (!roleIn(accountFor(session), company.id)) {
      throw new ApiError("forbidden", "You don't have access to that company.");
    }
    return discountsFor(company.id)
      .filter((option) => option.active)
      .map(({ active: _active, ...option }) => option);
  },

  async listPromotions(session, company) {
    await pause();
    if (!roleIn(accountFor(session), company.id)) {
      throw new ApiError("forbidden", "You don't have access to that company.");
    }
    return promotionsFor(company.id)
      .filter((promotion) => promotion.active)
      .map((promotion) => ({ ...promotion }));
  },

  async listCatalog(session, company, branch) {
    await pause();
    if (!["item", "group", "discount", "offer", "customer"].some((kind) => mayManageCatalog(kind, accessIn(accountFor(session), company.id)))) {
      throw new ApiError("forbidden", "You don't have permission for that.");
    }
    demoBranch(company, branch.id);
    return structuredClone({
      groups: [...groupsFor(company.id)].sort((a, b) => a.sortOrder - b.sortOrder),
      items: productsFor(company.id).map((product, index) => toCatalogItem(company.id, product, index)),
      discounts: discountsFor(company.id),
      offers: promotionsFor(company.id),
      tables: [...tablesFor(branch)].sort((a, b) => a.sortOrder - b.sortOrder),
      customers: customersFor(company.id),
      platforms: [...platformsFor(company.id)].sort((a, b) => a.sortOrder - b.sortOrder),
    });
  },

  async saveItem(session, company, _branch, input) {
    await pause();
    requireCatalogKind(session, company, "item");
    const problem = itemSaveProblem(input);
    if (problem) throw new ApiError("server", problem);
    const { item, variants, removed } = input;
    const group = existing(groupsFor(company.id), item.groupId);
    const list = productsFor(company.id);
    const ingredients = item.ingredients.map((entry) => entry.trim()).filter(Boolean);
    for (const variant of variants) {
      let product: Product;
      if (variant.id) product = existing(list, variant.id);
      else {
        product = { id: newId("p"), name: "", category: group.name, price: 0 };
        list.push(product);
      }
      product.name = variantFullName(item.name, variant.name, variants.length);
      product.category = group.name;
      product.price = variant.price;
      product.isIncludeVat = item.isIncludeVat;
      product.variantItem = item.name.trim();
      product.variantName = variant.name.trim();
      if (variant.code.trim()) product.code = variant.code.trim();
      else delete product.code;
      if (item.description.trim()) product.description = item.description.trim();
      else delete product.description;
      if (ingredients.length > 0) product.ingredients = ingredients;
      else delete product.ingredients;
      if (variant.stock === null) delete product.stock;
      else product.stock = variant.stock;
      itemMeta.set(product.id, { active: item.active, sortOrder: item.sortOrder });
      stockRuleOverrides.set(product.id, { unit: item.stockUnit.trim(), stockPerUnit: item.stockPerUnit });
    }
    for (const id of removed) {
      const index = list.findIndex((product) => product.id === id);
      if (index >= 0) list.splice(index, 1);
    }
  },

  async saveCatalogRecord(session, company, branch, record) {
    await pause();
    requireCatalogKind(session, company, record.kind);
    const problem = catalogRecordProblem(record);
    if (problem) throw new ApiError("server", problem);
    const name = record.name.trim();

    switch (record.kind) {
      case "group": {
        const groups = groupsFor(company.id);
        requireFreeName(groups, record.id, name);
        if (!record.id) {
          groups.push({ id: newId("g"), name, sortOrder: record.sortOrder, active: record.active });
          return;
        }
        const group = existing(groups, record.id);
        // Items and offers follow the group by name, so a rename carries them along.
        for (const product of productsFor(company.id)) {
          if (product.category === group.name) product.category = name;
        }
        for (const promotion of promotionsFor(company.id)) {
          const rule = promotion.rule;
          if (rule.kind !== "amount_off_order" && rule.scope.type === "category" && rule.scope.category === group.name) {
            rule.scope = { type: "category", category: name };
          }
        }
        Object.assign(group, { name, sortOrder: record.sortOrder, active: record.active });
        return;
      }
      case "item": {
        const group = existing(groupsFor(company.id), record.groupId);
        const list = productsFor(company.id);
        let product: Product;
        if (record.id) {
          product = existing(list, record.id);
        } else {
          product = { id: newId("p"), name, category: group.name, price: record.price };
          list.push(product);
        }
        product.name = name;
        product.category = group.name;
        product.price = record.price;
        product.isIncludeVat = record.isIncludeVat;
        const ingredients = record.ingredients.map((item) => item.trim()).filter(Boolean);
        if (record.code.trim()) product.code = record.code.trim();
        else delete product.code;
        if (record.description.trim()) product.description = record.description.trim();
        else delete product.description;
        if (ingredients.length > 0) product.ingredients = ingredients;
        else delete product.ingredients;
        if (record.variantItem?.trim() && record.variantName?.trim()) {
          product.variantItem = record.variantItem.trim();
          product.variantName = record.variantName.trim();
        } else if (record.variantItem !== undefined) {
          delete product.variantItem;
          delete product.variantName;
        }
        if (!record.trackStock) delete product.stock;
        else if (product.stock === undefined) product.stock = 0;
        itemMeta.set(product.id, { active: record.active, sortOrder: record.sortOrder });
        stockRuleOverrides.set(product.id, { unit: record.stockUnit.trim(), stockPerUnit: record.stockPerUnit });
        return;
      }
      case "discount": {
        const list = discountsFor(company.id);
        const values = { name, type: record.type, value: record.value, active: record.active };
        if (record.id) Object.assign(existing(list, record.id), values);
        else list.push({ id: newId("d"), ...values });
        return;
      }
      case "offer": {
        const list = promotionsFor(company.id);
        const values = { name, rule: structuredClone(record.rule), active: record.active };
        if (record.id) Object.assign(existing(list, record.id), values);
        else list.push({ id: newId("pr"), ...values });
        return;
      }
      case "table": {
        const list = tablesFor(demoBranch(company, branch.id));
        requireFreeName(list, record.id, name);
        const values = { name, sortOrder: record.sortOrder, active: record.active };
        if (record.id) Object.assign(existing(list, record.id), values);
        else list.push({ id: newId("t"), ...values });
        return;
      }
      case "platform": {
        const list = platformsFor(company.id);
        requireFreeName(list, record.id, name);
        const values = { name, sortOrder: record.sortOrder, active: record.active };
        if (record.id) Object.assign(existing(list, record.id), values);
        else list.push({ id: newId("pf"), ...values });
        return;
      }
      case "customer": {
        const list = customersFor(company.id);
        const cardNumber = normalizeCardNumber(record.cardNumber);
        if (cardNumber && list.some((item) => item.id !== record.id && item.cardNumber === cardNumber)) {
          throw new ApiError("duplicate", "That card belongs to another customer.");
        }
        const values = {
          name,
          mobile: record.mobile.trim(),
          cardNumber,
          discountPercent: record.discountPercent,
          membershipLevel: record.membershipLevel.trim(),
          loyaltyPoints: record.loyaltyPoints,
          prepaidBalance: record.prepaidBalance,
          active: record.active,
        };
        if (record.id) Object.assign(existing(list, record.id), values);
        else list.push({ id: newId("cu"), ...values });
        return;
      }
    }
  },

  async uploadItemPhoto(session, company, itemId, photo, target = "item") {
    await pause();
    requireCatalogKind(session, company, target);
    const problem = companyLogoProblem(photo);
    if (target === "platform") {
      const platform = existing(platformsFor(company.id), itemId);
      if (problem) throw new ApiError("invalid_logo", problem);
      platform.logoUrl = URL.createObjectURL(photo);
      return;
    }
    const product = existing(productsFor(company.id), itemId);
    if (problem) throw new ApiError("invalid_logo", problem);
    product.imageUrl = URL.createObjectURL(photo);
  },

  async listPaymentPlatforms(session, company) {
    await pause();
    if (!roleIn(accountFor(session), company.id)) {
      throw new ApiError("forbidden", "You don't have access to that company.");
    }
    return platformsFor(company.id)
      .filter((platform) => platform.active)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(({ active: _active, sortOrder: _order, ...platform }) => ({ ...platform }));
  },

  async getSalesReport(session, company, branch, filter) {
    requireBranchAccess(session, company, branch);
    const role = roleIn(accountFor(session), company.id);
    const visible = branches.filter((b) => b.companyId === company.id &&
      (role === "admin" || b.id === branch.id) && mayOpenBranch(accountFor(session), company.id, b.id));
    if (filter.branchId && !visible.some((b) => b.id === filter.branchId)) throw new ApiError("forbidden", "Branch access denied.");
    const sales = visible.filter((b) => !filter.branchId || b.id === filter.branchId).flatMap((b) =>
      [...salesByRequest.entries()].filter(([key, sale]) => key.startsWith(`${heldKey(company, b)}:`) &&
        sale.soldAt >= filter.from && sale.soldAt < filter.to).map(([, sale]) => ({
        id: sale.id, branchId: b.id, invoiceNumber: sale.invoiceNumber, soldAt: sale.soldAt,
        cashierName: sale.cashierName, currency: sale.currency, subtotal: sale.subtotal,
        discount: sale.discountTotal, tax: sale.tax, total: sale.total, returned: returnableFromSale(sale, b.id).returnedTotal,
        customerName: sale.customer.name, customerMobile: sale.customer.mobile,
        orderType: sale.customer.takeaway ? "takeaway" : "dine_in", tableName: sale.customer.table ?? "", taxPercent: sale.taxPercent,
        items: sale.lines.map((line) => ({ productId: line.id, name: line.name, quantity: line.quantity, total: line.total, unitPrice: line.unitPrice, discount: line.discount })),
        payments: sale.payment ? [{ name: sale.payment.platform ?? sale.payment.method, amount: sale.payment.amount, reference: sale.payment.reference ?? "", tendered: sale.payment.tendered, change: sale.payment.change }] : [],
      })));
    const stock = visible.filter((b) => !filter.branchId || b.id === filter.branchId).flatMap((b) =>
      (stockTransactions.get(heldKey(company, b)) ?? []).filter((t) => t.createdAt >= filter.from && t.createdAt < filter.to).map((t) => ({ ...t, branchId: b.id })));
    return structuredClone({ branches: visible, sales: sales.sort((a, b) => b.soldAt.localeCompare(a.soldAt)), stock: stock.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
  },

  async checkout(session, company, branch, input) {
    await pause();
    requireBranchAccess(session, company, branch);
    const key = heldKey(company, branch);
    const repeated = salesByRequest.get(`${key}:${input.requestId}`);
    if (repeated) return structuredClone(repeated);
    if (!webSaleOn(demoBranding)) throw new ApiError("web_sale_off", WEB_SALE_OFF);
    // A user sells only inside their own open shift, as on the server.
    const shift = openDemoShift(session, branch);
    if (!shift) throw new ApiError("shift_not_open", "Open your shift before selling.");
    if (input.draft.lines.length === 0) throw new ApiError("server", "An order needs at least one item.");

    // Names, prices and discounts come from the menu, as the server does it.
    const menu = branchMenu(company.id, branch.id);
    const lines = input.draft.lines.map((line) => {
      const product = menu.find((item) => item.id === line.id);
      if (!product) throw new ApiError("price_changed", "An item is no longer on the menu.");
      return {
        id: product.id,
        name: product.name,
        quantity: line.quantity,
        unitPrice: product.price,
        ...(product.isIncludeVat === undefined ? {} : { taxIncluded: product.isIncludeVat }),
      };
    });
    const picked = input.draft.discount;
    const option = picked ? discountsFor(company.id).find((item) => item.id === picked.id && item.active) : undefined;
    if (picked && !option) throw new ApiError("price_changed", "That discount is no longer offered.");
    const mobile = input.draft.customer.mobile.trim();
    const customer = customersFor(company.id).find(
      (item) => item.active && (mobile ? item.mobile === mobile : item.name === input.draft.customer.name.trim() && item.cardNumber !== ""),
    );
    const { discountPercent: _claimed, ...shown } = cleanCustomer(input.draft.customer);
    const priced: OrderDraft = {
      customer: { ...shown, ...(customer && customer.discountPercent > 0 ? { discountPercent: customer.discountPercent } : {}) },
      lines,
      ...(option ? { discount: { id: option.id, name: option.name, type: option.type, value: option.value } } : {}),
      ...(input.draft.customerDiscountApplied ? { customerDiscountApplied: true } : {}),
    };
    const settings = settingsByBranch.get(key) ?? DEFAULT_SETTINGS;
    const sale = priceSale(priced, branchPricing(priced, promotionsFor(company.id), productsFor(company.id), settings));
    const total = sale.totals.total;
    if (!sameTotal(total, input.expectedTotal)) throw new ApiError("price_changed", "The total has changed.");
    if (total > 0 && !paymentMethodEnabled(input.payment.method, settings.enabledPaymentMethods)) {
      throw new ApiError("invalid_payment", "That payment method is not enabled for this branch.");
    }

    const problem = paymentProblem(total, input.payment, customer?.prepaidBalance);
    if (problem) {
      throw new ApiError(input.payment.method === "prepaid_balance" ? "insufficient_balance" : "invalid_payment", problem);
    }
    const platform =
      input.payment.method === "platform" && total > 0
        ? platformsFor(company.id).find((item) => item.id === input.payment.platformId && item.active)
        : undefined;
    if (input.payment.method === "platform" && total > 0 && !platform) {
      throw new ApiError("invalid_payment", "That platform is not enabled.");
    }

    // Nothing is changed until every item has been checked.
    const stock = productsFor(company.id);
    for (const line of lines) {
      const product = stock.find((item) => item.id === line.id);
      if (product?.stock !== undefined && !settings.sellNegativeStock && product.stock < line.quantity) {
        throw new ApiError("insufficient_stock", "Not enough stock.");
      }
    }
    for (const line of lines) {
      const index = stock.findIndex((item) => item.id === line.id);
      const product = stock[index];
      if (product?.stock !== undefined) stock[index] = { ...product, stock: product.stock - line.quantity };
    }
    const payment = settlePayment(total, input.payment, platform?.name);
    if (payment?.method === "prepaid_balance" && customer) customer.prepaidBalance -= payment.amount;

    const number = (invoiceCounts.get(key) ?? 0) + 1;
    invoiceCounts.set(key, number);
    const saved = buildSale(
      {
        id: newId("s"),
        invoiceNumber: `INV-${String(number).padStart(6, "0")}`,
        soldAt: new Date().toISOString(),
        cashierName: session.user.displayName,
      },
      priced.customer,
      sale,
      payment,
      settings.currency,
    );
    salesByRequest.set(`${key}:${input.requestId}`, saved);
    shiftOfSale.set(saved.id, shift.id);
    return structuredClone(saved);
  },

  async getShift(session, company, branch) {
    await pause();
    requireBranchAccess(session, company, branch);
    const shift = openDemoShift(session, branch);
    return shift ? shiftWithSales(shift) : null;
  },

  async openShift(session, company, branch, openingCash) {
    await pause();
    requireBranchAccess(session, company, branch);
    const existing = openDemoShift(session, branch);
    if (existing) return shiftWithSales(existing);
    if (!webSaleOn(demoBranding)) throw new ApiError("web_sale_off", WEB_SALE_OFF);
    if (!maySell(roleIn(accountFor(session), company.id) ?? "")) throw new ApiError("shift_not_allowed", MANAGER_NO_SHIFT);
    const shift: DemoShift = {
      id: newId("sh"),
      ownerId: session.user.id,
      companyId: company.id,
      branchId: branch.id,
      cashierName: session.user.displayName,
      status: "open",
      openedAt: new Date().toISOString(),
      closedAt: null,
      openingCash,
      countedCash: null,
      note: "",
    };
    demoShifts.push(shift);
    return shiftWithSales(shift);
  },

  async closeShift(session, company, branch, input) {
    await pause();
    requireBranchAccess(session, company, branch);
    const shift = openDemoShift(session, branch);
    if (!shift) throw new ApiError("shift_not_open", "No shift is open.");
    if ((heldOrders.get(heldKey(company, branch)) ?? []).some((order) => heldOwners.get(order.id) === session.user.id))
      throw new ApiError("held_orders_open", "Orders are still on hold.");
    shift.status = "closed";
    shift.closedAt = new Date().toISOString();
    shift.countedCash = input.countedCash;
    shift.note = input.note.trim();
    return shiftWithSales(shift);
  },

  async shiftPeople(session, company, shift) {
    await pause();
    const target = demoForceTarget(session, company, shift.id);
    const members = accounts.filter(
      (a) =>
        a.active &&
        !a.systemAdmin &&
        a.id !== target.ownerId &&
        (roleIn(a, company.id) === "admin" || assignedBranchIds(a, company.id).includes(target.branchId)),
    );
    return {
      collectors: members
        .filter((a) => mayCollect(roleIn(a, company.id) ?? ""))
        .map((a) => ({ id: a.id, name: a.displayName, ready: demoCodes.get(a.id)?.confirmed === true })),
      cashiers: members.filter((a) => maySell(roleIn(a, company.id) ?? "manager")).map((a) => ({ id: a.id, name: a.displayName })),
    };
  },

  async forceCloseShift(session, company, shift, input) {
    await pause();
    const target = demoForceTarget(session, company, shift.id);
    const people = await this.shiftPeople(session, company, shift);
    const { handover } = input;
    if (handover.kind === "collected") {
      const person = people.collectors.find((item) => item.id === handover.userId);
      if (!person) throw new ApiError("forbidden", "That person can't collect cash here.");
      const saved = demoCodes.get(person.id);
      if (!saved?.confirmed) throw new ApiError("authenticator_not_set", "Their code is not set up.");
      const step = await matchingStep(saved.secret, handover.code.trim(), Date.now(), saved.lastStep);
      if (step === null) throw new ApiError("invalid_code", "That code is not right.");
      demoCodes.set(person.id, { ...saved, lastStep: step });
      target.handover = { kind: "collected", toName: person.name, status: "received", receivedCash: input.countedCash };
    } else {
      const person = people.cashiers.find((item) => item.id === handover.userId);
      if (!person) throw new ApiError("forbidden", "That user can't take the cash.");
      target.handover = { kind: "transferred", toName: person.name, status: "pending", receivedCash: null };
    }
    target.status = "closed";
    target.closedAt = new Date().toISOString();
    target.countedCash = input.countedCash;
    target.note = input.note.trim();
    target.closedByName = session.user.displayName;
    return shiftWithSales(target);
  },

  async openShifts(session, company) {
    await pause();
    const caller = accountFor(session);
    if (!mayCollect(roleIn(caller, company.id) ?? "")) throw new ApiError("forbidden", "Only an admin or manager can see the open shifts.");
    const visible = branches.filter((b) => b.companyId === company.id && mayOpenBranch(caller, company.id, b.id));
    return openShiftBranches(
      visible,
      demoShifts.filter((shift) => shift.companyId === company.id && shift.status === "open").map(shiftWithSales),
      caller.id,
    );
  },

  async listShifts(session, company, branch, filter) {
    await pause();
    requireBranchAccess(session, company, branch);
    const admin = roleIn(accountFor(session), company.id) === "admin";
    // A manager sees every cashier's shift in the open branch, to close one a cashier left open.
    const manager = roleIn(accountFor(session), company.id) === "manager";
    if (!admin && filter.branchId && filter.branchId !== branch.id) throw new ApiError("forbidden", "Branch access denied.");
    return demoShifts
      .filter(
        (shift) =>
          shift.companyId === company.id &&
          shift.openedAt >= filter.from &&
          shift.openedAt < filter.to &&
          (admin
            ? !filter.branchId || shift.branchId === filter.branchId
            : shift.branchId === branch.id && (manager || shift.ownerId === session.user.id)),
      )
      .map(shiftWithSales)
      .reverse();
  },

  async syncOfflineSale(session, companyId, branchId, sale) {
    await pause();
    const key = `${companyId}:${branchId}:${sale.requestId}`;
    const repeated = salesByRequest.get(key);
    if (repeated) return { invoiceNumber: repeated.invoiceNumber, alreadySaved: true };
    const problem = offlineSaleProblem(sale);
    if (problem) throw new ApiError("invalid_sale", problem);
    // Already sold: the stock follows the sale even below zero.
    const stock = productsFor(companyId);
    for (const line of sale.lines) {
      const index = stock.findIndex((item) => item.id === line.id);
      const product = stock[index];
      if (product?.stock !== undefined) stock[index] = { ...product, stock: product.stock - line.quantity };
    }
    salesByRequest.set(key, saleFromOffline(sale, session.user.displayName));
    return { invoiceNumber: sale.invoiceNumber, alreadySaved: false };
  },

  async createPromotion() {
    throw new ApiError("forbidden", "Offers are supplied by the API and cannot be changed here.");
  },

  async setPromotionActive() {
    throw new ApiError("forbidden", "Offers are supplied by the API and cannot be changed here.");
  },

  async listUsers(session, company) {
    await pause();
    requireAdmin(session, company);
    // The system admin sits above every company and is never listed with its users.
    return accounts
      .filter((a) => roleIn(a, company.id) && !a.systemAdmin)
      .map((a) => ({ ...toStaff(a, company.id), codeReady: demoCodes.get(a.id)?.confirmed === true }));
  },

  async collectionCode(session, company) {
    await pause();
    const account = accountFor(session);
    return {
      allowed: mayCollect(roleIn(account, company.id) ?? ""),
      ready: demoCodes.get(account.id)?.confirmed === true,
    };
  },

  async startCollectionCode(session, company, userId) {
    await pause();
    const account = demoCodeTarget(session, company, userId);
    const secret = newSecret();
    demoCodes.set(account.id, { secret, confirmed: false, lastStep: 0 });
    return { secret, link: authenticatorLink(secret, account.username, "BeanzPOS") };
  },

  async confirmCollectionCode(session, company, userId, code) {
    await pause();
    const account = demoCodeTarget(session, company, userId);
    const saved = demoCodes.get(account.id);
    if (!saved) throw new ApiError("authenticator_not_set", "Start the setup first.");
    const step = await matchingStep(saved.secret, code.trim(), Date.now(), saved.lastStep);
    if (step === null) throw new ApiError("invalid_code", "That code is not right.");
    demoCodes.set(account.id, { secret: saved.secret, confirmed: true, lastStep: step });
  },

  async createUser(session, company, input) {
    await pause();
    requireAdmin(session, company);
    requireFreeUsername(input.username);
    const branchIds = input.role === "admin" ? [] : [...new Set(input.branchIds ?? [])];
    for (const id of branchIds) demoBranch(company, id);
    const account: DemoAccount = {
      id: newId("u"),
      username: normalizeUsername(input.username),
      password: input.password,
      displayName: input.displayName.trim(),
      active: true,
      memberships: [{ companyId: company.id, role: input.role, branchIds }],
    };
    accounts.push(account);
    return toStaff(account, company.id);
  },

  async setUserActive(session, company, userId, active) {
    await pause();
    const admin = requireAdmin(session, company);
    const account = accounts.find((a) => a.id === userId && roleIn(a, company.id));
    if (!account || account.id === admin.id || account.systemAdmin) {
      throw new ApiError("forbidden", "That user can't be changed.");
    }
    account.active = active;
    return toStaff(account, company.id);
  },

  async setUserScreens(session, company, userId, screens) {
    await pause();
    const admin = requireAdmin(session, company);
    const account = accounts.find((a) => a.id === userId && roleIn(a, company.id));
    const membership = account?.memberships.find((m) => m.companyId === company.id);
    if (!account || !membership || account.id === admin.id || account.systemAdmin) {
      throw new ApiError("forbidden", "That user can't be changed.");
    }
    const { hidden, extra } = screenChoice(membership.role, screens);
    membership.hiddenScreens = hidden;
    membership.extraScreens = extra;
    return toStaff(account, company.id);
  },

  async moveUser(session, company, userId, targetCompanyId, branchIds) {
    await pause();
    const admin = requireAdmin(session, company);
    const target = companies.find((c) => c.id === targetCompanyId);
    const account = accounts.find((a) => a.id === userId);
    const membership = account?.memberships.find((m) => m.companyId === company.id);
    if (
      !target ||
      !account ||
      !membership ||
      roleIn(admin, target.id) !== "admin" ||
      account.id === admin.id ||
      account.systemAdmin ||
      !mayBeMoved(membership.role) ||
      Object.keys(moveProblems({ currentId: company.id, targetId: target.id, branchIds })).length > 0
    ) {
      throw new ApiError("forbidden", "That user can't be moved.");
    }
    if (roleIn(account, target.id)) throw new ApiError("already_member", "Already in that company.");
    for (const id of branchIds) demoBranch(target, id);
    if (demoShifts.some((shift) => shift.companyId === company.id && shift.ownerId === account.id && shift.status === "open")) {
      throw new ApiError("user_shift_open", "The user's shift is still open.");
    }
    const holds = [...heldOrders.entries()].some(
      ([key, orders]) => key.startsWith(`${company.id}:`) && orders.some((order) => heldOwners.get(order.id) === account.id),
    );
    if (holds) throw new ApiError("user_held_orders", "The user still has orders on hold.");
    membership.companyId = target.id;
    membership.branchIds = [...new Set(branchIds)];
  },

  async setUserPassword(session, company, userId, password) {
    await pause();
    requireAdmin(session, company);
    const problem = passwordError(password);
    if (problem) throw new ApiError("server", problem);
    const account = accounts.find((a) => a.id === userId && roleIn(a, company.id));
    if (!account || account.systemAdmin) throw new ApiError("forbidden", "That user can't be changed.");
    account.password = password;
  },

  async holdOrder(session, company, branch, draft) {
    await pause();
    requireBranchAccess(session, company, branch);
    if (draft.lines.length === 0) {
      throw new ApiError("server", "An order needs at least one item to be held.");
    }
    const key = heldKey(company, branch);
    const settings = settingsByBranch.get(key) ?? DEFAULT_SETTINGS;
    const held: HeldOrder = {
      id: newId("h"),
      reference: `H-${String(++heldCount).padStart(4, "0")}`,
      customer: { ...draft.customer },
      lines: draft.lines.map((line) => ({ ...line })),
      ...(draft.discount ? { discount: { ...draft.discount } } : {}),
      ...(draft.customerDiscountApplied ? { customerDiscountApplied: true } : {}),
      total: orderTotals(
        draft.lines,
        branchPricing(draft, promotionsFor(company.id), productsFor(company.id), settings),
      ).total,
      heldAt: new Date().toISOString(),
    };
    heldOrders.set(key, [held, ...(heldOrders.get(key) ?? [])]);
    heldOwners.set(held.id, session.user.id);
    return held;
  },

  async listHeldOrders(session, company, branch) {
    await pause();
    requireBranchAccess(session, company, branch);
    return [...(heldOrders.get(heldKey(company, branch)) ?? [])];
  },

  async resumeHeldOrder(session, company, branch, orderId) {
    await pause();
    requireBranchAccess(session, company, branch);
    const key = heldKey(company, branch);
    const list = heldOrders.get(key) ?? [];
    const order = list.find((o) => o.id === orderId);
    if (!order) throw new ApiError("not_found", "That order is no longer on hold.");
    heldOrders.set(
      key,
      list.filter((o) => o.id !== orderId),
    );
    return order;
  },

  async listStockInRules(session, company, branch) {
    await pause();
    requireStockAccess(session, company, branch);
    return menuFor(company.id).map((product) => stockInRuleFor(product.id));
  },

  async stockIn(session, company, branch, input) {
    await pause();
    const account = requireStockAccess(session, company, branch);
    const rule = stockInRuleFor(input.productId);
    const increase = stockInIncrease(rule, input.quantity);
    if (increase <= 0) throw new ApiError("server", "That quantity adds no stock.");
    const product = changeStock(company, input.productId, increase);
    return recordStock(company, branch, account, "stock_in", {
      lines: [{ name: product.name, quantity: input.quantity, unit: rule.unit }],
      stockChange: increase,
      stockAfter: product.stock ?? null,
    });
  },

  async stockOut(session, company, branch, input) {
    await pause();
    const account = requireStockAccess(session, company, branch);
    if (!input.reason.trim()) throw new ApiError("server", "Stock out needs a reason.");
    if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
      throw new ApiError("server", "That quantity can't be removed.");
    }
    const product = changeStock(company, input.productId, -input.quantity);
    return recordStock(company, branch, account, "stock_out", {
      lines: [{ name: product.name, quantity: input.quantity, unit: "Piece" }],
      stockChange: -input.quantity,
      stockAfter: product.stock ?? null,
      reason: input.reason.trim(),
      note: input.note,
    });
  },

  async findCustomerByCard(session, company, cardNumber) {
    await pause();
    if (!roleIn(accountFor(session), company.id)) {
      throw new ApiError("forbidden", "You don't have access to that company.");
    }
    const number = normalizeCardNumber(cardNumber);
    const customer = customersFor(company.id).find((item) => item.active && item.cardNumber === number);
    if (!number || !customer) throw new ApiError("unknown_card", "That card is not registered to a customer.");
    return {
      mobile: customer.mobile,
      name: customer.name,
      ...(customer.discountPercent > 0 ? { discountPercent: customer.discountPercent } : {}),
      card: {
        ...(customer.membershipLevel ? { membershipLevel: customer.membershipLevel } : {}),
        loyaltyPoints: customer.loyaltyPoints,
        prepaidBalance: customer.prepaidBalance,
      },
    };
  },

  async findSaleForReturn(session, company, branch, invoiceNumber) {
    await pause();
    requireBranchAccess(session, company, branch);
    if (!mayOpen("salesReturn", accessIn(accountFor(session), company.id))) throw new ApiError("forbidden", "You don't have permission for that.");
    const typed = invoiceNumber.trim().toUpperCase();
    const number = /^\d{1,6}$/.test(typed) ? `INV-${typed.padStart(6, "0")}` : typed;
    const sale = branchSales(company, branch).find((item) => item.invoiceNumber === number);
    return sale ? structuredClone(returnableFromSale(sale, branch.id)) : null;
  },

  async returnSale(session, company, branch, input) {
    await pause();
    requireBranchAccess(session, company, branch);
    const account = accountFor(session);
    if (!mayOpen("salesReturn", accessIn(account, company.id))) throw new ApiError("forbidden", "You don't have permission for that.");
    if (!maySell(roleIn(account, company.id) ?? "")) throw new ApiError("shift_not_allowed", MANAGER_NO_SHIFT);
    const repeated = demoReturns.find((row) => row.requestId === input.requestId && row.branchId === branch.id);
    if (repeated) return structuredClone(publicReturn(repeated));
    const shift = demoShifts.find((row) => row.ownerId === account.id && row.branchId === branch.id && row.status === "open");
    if (!shift) throw new ApiError("shift_not_open", "Open your shift before making a return.");
    const sale = branchSales(company, branch).find((item) => item.id === input.saleId);
    if (!sale) throw new ApiError("sale_not_found", "That invoice was not found in this branch.");
    const returnable = returnableFromSale(sale, branch.id);
    const lines = input.lines.filter((line) => line.quantity !== 0);
    const problem = returnProblem(returnable, lines, input.reason, input.note);
    if (problem) throw new ApiError("return_too_much", problem);
    const amounts = returnAmounts(returnable, lines);
    if (Math.round(amounts.total * 100) !== Math.round(input.expectedTotal * 100)) {
      throw new ApiError("return_changed", "The invoice changed since you looked it up.");
    }
    for (const line of amounts.lines) {
      returnedQuantity.set(line.lineId, (returnedQuantity.get(line.lineId) ?? 0) + line.quantity);
      const sold = sale.lines[Number(line.lineId.split(":").pop())];
      // Returned items go back into stock where the item still keeps stock.
      const product = sold ? productsFor(company.id).find((item) => item.id === sold.id) : undefined;
      if (product?.stock !== undefined) changeStock(company, product.id, Math.ceil(line.quantity));
    }
    const count = demoReturns.filter((row) => row.branchId === branch.id).length + 1;
    const saved: DemoReturn = {
      id: newId("ret"),
      branchId: branch.id,
      returnNumber: `RET-${String(count).padStart(6, "0")}`,
      returnedAt: new Date().toISOString(),
      invoiceNumber: sale.invoiceNumber,
      cashierName: session.user.displayName,
      reason: input.reason.trim(),
      note: input.note.trim(),
      currency: sale.currency,
      total: amounts.total,
      lines: amounts.lines.map((line) => ({ name: line.name, quantity: line.quantity, total: line.total })),
      refunds: amounts.refunds.map((refund) => ({ name: refund.name, amount: refund.amount })),
      companyId: company.id,
      saleId: sale.id,
      shiftId: shift.id,
      requestId: input.requestId,
      cashRefund: amounts.refunds.filter((refund) => refund.method === "cash").reduce((sum, refund) => sum + refund.amount, 0),
    };
    demoReturns.push(saved);
    return structuredClone(publicReturn(saved));
  },

  async listReturns(session, company, branch, filter) {
    await pause();
    requireBranchAccess(session, company, branch);
    const account = accountFor(session);
    if (!mayOpen("reportReturns", accessIn(account, company.id))) throw new ApiError("forbidden", "You don't have permission for that.");
    const admin = roleIn(account, company.id) === "admin";
    if (filter.branchId && filter.branchId !== branch.id && !admin) throw new ApiError("forbidden", "Branch access denied.");
    return structuredClone(
      demoReturns
        .filter((row) => row.companyId === company.id && row.returnedAt >= filter.from && row.returnedAt < filter.to &&
          (filter.branchId ? row.branchId === filter.branchId : admin || row.branchId === branch.id))
        .sort((a, b) => b.returnedAt.localeCompare(a.returnedAt))
        .map(publicReturn),
    );
  },

  async purchaseCashBoxes(session, company, branch) {
    await pause();
    requirePurchaseAccess(session, company, branch);
    return demoCashBoxes(company, branch);
  },

  async payPurchase(session, company, purchaseId, input) {
    await pause();
    const purchase = demoPurchases.find((row) => row.id === purchaseId && row.companyId === company.id);
    if (!purchase) throw new ApiError("purchase_invalid", "That purchase was not found.");
    const branch = branches.find((item) => item.id === purchase.branchId);
    if (!branch) throw new ApiError("purchase_invalid", "That purchase was not found.");
    requirePurchaseAccess(session, company, branch);
    if (purchase.paidRequests.includes(input.requestId)) return structuredClone(publicPurchase(purchase));
    const boxes = demoCashBoxes(company, branch);
    const problem = purchasePaymentProblem(purchaseDue(purchase.total, [{ amount: purchase.paid }]), input, boxes);
    if (problem) throw new ApiError(/cash box/.test(problem) ? "cash_box" : /more than what is due|already paid/.test(problem) ? "purchase_changed" : "purchase_invalid", problem);
    purchase.payments.push({ method: input.method, amount: input.amount, reference: input.reference.trim(), cashBox: input.method === "cash" ? (boxes.find((box) => box.shiftId === input.shiftId)?.cashierName ?? "") : "" });
    if (input.method === "cash" && input.shiftId) purchase.cash.push({ shiftId: input.shiftId, amount: input.amount });
    purchase.paid = Math.round((purchase.paid + input.amount) * 100) / 100;
    purchase.paidRequests.push(input.requestId);
    return structuredClone(publicPurchase(purchase));
  },

  async listRawMaterials(session, company, branch) {
    await pause();
    requirePurchaseAccess(session, company, branch);
    return structuredClone(materialsFor(company.id)).sort((a, b) => a.name.localeCompare(b.name));
  },

  async addRawMaterial(session, company, branch, input) {
    await pause();
    requirePurchaseAccess(session, company, branch);
    const name = input.name.trim().replace(/\s+/g, " ");
    const problem = materialProblem(name, input.unit);
    if (problem) throw new ApiError("purchase_invalid", problem);
    const list = materialsFor(company.id);
    const same = list.find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (same) return { ...same };
    const made = { id: newId("material"), name, unit: input.unit };
    list.push(made);
    return { ...made };
  },

  async attachPurchaseFile(session, company, purchaseId, file) {
    await pause();
    const purchase = demoPurchases.find((row) => row.id === purchaseId && row.companyId === company.id);
    const branch = branches.find((item) => item.id === purchase?.branchId);
    if (!purchase || !branch) throw new ApiError("purchase_invalid", "That purchase was not found.");
    requirePurchaseAccess(session, company, branch);
    const problem = attachmentProblem(file, purchase.attachments.length) ?? (attachmentMatches(file.type, await fileBytes(file)) ? null : "That file is not the picture or PDF its name says.");
    if (problem) throw new ApiError("attachment_invalid", problem);
    purchase.attachments.push({ id: newId("att"), name: file.name, type: file.type, url: typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : "" });
    return structuredClone(publicPurchase(purchase));
  },

  async removePurchaseAttachment(session, company, purchaseId, attachmentId) {
    await pause();
    const purchase = demoPurchases.find((row) => row.id === purchaseId && row.companyId === company.id);
    const branch = branches.find((item) => item.id === purchase?.branchId);
    if (!purchase || !branch) throw new ApiError("purchase_invalid", "That purchase was not found.");
    requirePurchaseAccess(session, company, branch);
    purchase.attachments = purchase.attachments.filter((item) => item.id !== attachmentId);
    return structuredClone(publicPurchase(purchase));
  },

  async listPurchases(session, company, branch, filter) {
    await pause();
    const account = requirePurchaseAccess(session, company, branch);
    const admin = roleIn(account, company.id) === "admin";
    return structuredClone(
      demoPurchases
        .filter((row) => row.companyId === company.id && row.purchaseDate >= filter.from && row.purchaseDate <= filter.to && (admin || row.branchId === branch.id))
        .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate) || b.createdAt.localeCompare(a.createdAt))
        .map(publicPurchase),
    );
  },

  async recordPurchase(session, company, branch, input) {
    await pause();
    requirePurchaseAccess(session, company, branch);
    const repeated = demoPurchases.find((row) => row.requestId === input.requestId && row.branchId === branch.id);
    if (repeated) return structuredClone(publicPurchase(repeated));
    const problem = purchaseProblem(input, demoCashBoxes(company, branch));
    if (problem) throw new ApiError(/cash box/.test(problem) ? "cash_box" : "purchase_invalid", problem);
    const totals = purchaseTotals(input.lines, input);
    if (Math.round(totals.total * 100) !== Math.round(input.expectedTotal * 100)) throw new ApiError("purchase_changed", "The totals changed since you looked.");
    const materials = input.lines.map((line) => materialsFor(company.id).find((item) => item.id === line.materialId));
    if (materials.some((material) => !material)) throw new ApiError("purchase_invalid", "A raw material on the purchase is not in the list.");
    const count = demoPurchases.filter((row) => row.branchId === branch.id).length + 1;
    const number = `PUR-${String(count).padStart(6, "0")}`;
    const boxes = demoCashBoxes(company, branch);
    const lines = input.lines.map((line, index) => {
      const material = materials[index]!;
      material.unit = line.unit;
      return { name: material.name, quantity: line.quantity, unit: line.unit, unitPrice: unitPrice(line.quantity, line.amount), total: line.amount, taxIncluded: line.taxIncluded };
    });
    const saved: DemoPurchase = {
      id: newId("pur"),
      branchId: branch.id,
      purchaseNumber: number,
      purchaseDate: input.purchaseDate,
      createdAt: new Date().toISOString(),
      createdByName: session.user.displayName,
      supplierName: input.supplierName.trim(),
      currency: (settingsByBranch.get(heldKey(company, branch)) ?? DEFAULT_SETTINGS).currency,
      subtotal: totals.subtotal,
      discount: totals.discount,
      taxPercent: input.taxPercent,
      pricesIncludeTax: input.lines.every((line) => line.taxIncluded),
      tax: totals.tax,
      total: totals.total,
      paid: input.payments.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0) / 100,
      lines,
      payments: input.payments.map((payment) => ({
        method: payment.method,
        amount: payment.amount,
        reference: payment.reference.trim(),
        cashBox: payment.method === "cash" ? (boxes.find((box) => box.shiftId === payment.shiftId)?.cashierName ?? "") : "",
      })),
      companyId: company.id,
      requestId: input.requestId,
      paidRequests: [],
      attachments: [],
      cash: input.payments.flatMap((payment) => (payment.method === "cash" && payment.shiftId ? [{ shiftId: payment.shiftId, amount: payment.amount }] : [])),
    };
    demoPurchases.push(saved);
    return structuredClone(publicPurchase(saved));
  },

  async listStockTransactions(session, company, branch) {
    await pause();
    requireStockAccess(session, company, branch);
    return [...(stockTransactions.get(heldKey(company, branch)) ?? [])];
  },

  async logout() {},
};
