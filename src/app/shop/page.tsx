"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  Home,
  LayoutGrid,
  Search,
  Package,
  Building2,
  User,
  Bell,
  MapPin,
  LocateFixed,
  Map as MapIcon,
  ShoppingCart,
  Plus,
  Minus,
  Pencil,
  Tag,
  CheckCircle2,
  AlertTriangle,
  X,
  Heart,
  Repeat,
  CreditCard,
  Headphones,
  MessageCircle,
  LogOut,
  RotateCcw,
  Pause,
  Play,
  SkipForward,
  Star,
  Trash2,
  Truck,
  Save,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Clock,
  FileText,
  Mail,
  Bike,
  Download,
  PhoneCall,
  Gift,
  MoreVertical,
  Copy,
} from "lucide-react";
import { useAppStore } from "@/lib/client/session-store";
import { formatINR } from "@/lib/money";
import {
  getDeliveryRadiusKm,
  getDistanceKm,
} from "@/lib/delivery-coverage";
import type {
  Business,
  Category,
  CustomerSummary,
  CustomerSubscription,
  DeliveryOrder,
  SaleRecord,
  SavedCustomerAddress,
  StoreBranch,
} from "@/types/domain";
import { MapLocationPickerModal } from "@/components/MapLocationPickerModal";
import { MotionReveal } from "@/components/MotionReveal";
import { LiveOrderTrackerCard } from "@/components/LiveOrderTrackerCard";
import { ReceiptPreviewModal } from "@/components/ReceiptPreviewModal";
import {
  OnlinePaymentModal,
  type PaymentOrderSession,
  type VerifiedOnlinePayment,
} from "@/components/OnlinePaymentModal";
import {
  ShopProductCard,
  type StorefrontProduct,
} from "@/components/ShopProductCard";
import { getCategoryImageUrl, getProductImageUrl } from "@/lib/product-images";
import {
  calculateCouponDiscountPaise,
  getStorefrontCoupons,
} from "@/lib/storefront-promotions";

type NavSection =
  | "home"
  | "categories"
  | "search"
  | "offers"
  | "cart"
  | "orders"
  | "account";
type AccountSubTab =
  | "profile"
  | "addresses"
  | "wishlist"
  | "subscriptions"
  | "rewards"
  | "payments"
  | "support";

const NAV_SECTIONS: NavSection[] = [
  "home",
  "categories",
  "search",
  "offers",
  "cart",
  "orders",
  "account",
];
const ACCOUNT_SUB_TABS: AccountSubTab[] = [
  "profile",
  "addresses",
  "wishlist",
  "subscriptions",
  "rewards",
  "payments",
  "support",
];

interface PaymentHistoryItem {
  orderId: string;
  orderNumber: string;
  amountPaise: number;
  method: string;
  paid: boolean;
  status: string;
  createdAt: string;
}

type CustomerInstallPromptEvent = Event & {
  prompt?: () => Promise<void>;
  userChoice?: Promise<{ outcome: "accepted" | "dismissed" }>;
};

type StorefrontMarketing = Pick<
  Business,
  "name" | "logoUrl" | "storefrontPosters" | "storefrontOffers" | "storefrontCoupons"
>;

function formatOrderPlacedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Placed at date unavailable";
  const day = date.getDate();
  const suffix =
    day % 100 >= 11 && day % 100 <= 13
      ? "th"
      : day % 10 === 1
        ? "st"
        : day % 10 === 2
          ? "nd"
          : day % 10 === 3
            ? "rd"
            : "th";
  const dateLabel = date.toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
  });
  const timeLabel = date
    .toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
    })
    .toUpperCase();
  return `Placed at ${day}${suffix} ${dateLabel}, ${timeLabel}`;
}

export default function CustomerShopPage() {
  const router = useRouter();
  const {
    user,
    activeStoreId,
    setActiveStoreId,
    logout,
    refreshSession,
  } = useAppStore();

  const [section, setSectionState] = useState<NavSection>("home");
  const [accountTab, setAccountTabState] =
    useState<AccountSubTab>("addresses");
  const [loading, setLoading] = useState(true);
  const [accountLoading, setAccountLoading] = useState(true);

  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [branches, setBranches] = useState<StoreBranch[]>([]);
  const [orderStores, setOrderStores] = useState<StoreBranch[]>([]);
  const [business, setBusiness] = useState<Business | null>(null);
  const [storefrontMarketing, setStorefrontMarketing] =
    useState<StorefrontMarketing | null>(null);
  const [storefrontName, setStorefrontName] = useState("");
  const [installPrompt, setInstallPrompt] = useState<CustomerInstallPromptEvent | null>(null);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [appInstalled, setAppInstalled] = useState(false);
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [selectedOrderId, setSelectedOrderIdState] = useState<string | null>(
    null
  );
  const [ratingDrafts, setRatingDrafts] = useState<
    Record<
      string,
      { orderRating: number; deliveryPersonRating: number; feedback: string }
    >
  >({});
  const [savingRatingOrderId, setSavingRatingOrderId] = useState<string | null>(null);
  const [expandedRatingOrderId, setExpandedRatingOrderId] = useState<string | null>(
    null
  );
  const [openOrderMenuId, setOpenOrderMenuId] = useState<string | null>(null);
  const [orderFilter, setOrderFilter] = useState<
    "all" | "active" | "delivered" | "cancelled"
  >("all");
  const [invoicesByOrderId, setInvoicesByOrderId] = useState<Record<string, SaleRecord>>({});
  const [activeInvoiceSale, setActiveInvoiceSale] = useState<SaleRecord | null>(null);
  const [openInvoiceEmailForm, setOpenInvoiceEmailForm] = useState(false);
  const [emailingOrderId, setEmailingOrderId] = useState<string | null>(null);
  const [invoiceEmail, setInvoiceEmail] = useState("");
  const invoiceEmailInitRef = useRef(false);
  const [savedAddresses, setSavedAddresses] = useState<SavedCustomerAddress[]>([]);
  const [customerProfile, setCustomerProfile] = useState<CustomerSummary | null>(null);
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [subscriptions, setSubscriptions] = useState<CustomerSubscription[]>([]);
  const [paymentHistory, setPaymentHistory] = useState<PaymentHistoryItem[]>([]);
  const [profileName, setProfileName] = useState(user?.name ?? "");

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [onlyOffers, setOnlyOffers] = useState(false);
  const [sortBy, setSortBy] = useState<"default" | "price_asc" | "discount_desc">("default");

  const [cart, setCart] = useState<Record<string, number>>({});
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryZipcode, setDeliveryZipcode] = useState("");
  const [customerLocation, setCustomerLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [routeEtaMinutes, setRouteEtaMinutes] = useState<number | null>(null);
  const [routeEtaStatus, setRouteEtaStatus] = useState<
    "location" | "loading" | "ready" | "unavailable"
  >("location");
  const [deliveryInstructions, setDeliveryInstructions] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<
    "cod" | "upi_on_delivery" | "prepaid_online"
  >("cod");

  const [detectingLocation, setDetectingLocation] = useState(false);
  const [locationHint, setLocationHint] = useState("");
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [showAddressMapPicker, setShowAddressMapPicker] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [cartStep, setCartStep] = useState<1 | 2>(1);
  const [detailProduct, setDetailProduct] = useState<StorefrontProduct | null>(null);
  const [subscriptionProduct, setSubscriptionProduct] =
    useState<StorefrontProduct | null>(null);
  const [paymentSession, setPaymentSession] = useState<PaymentOrderSession | null>(null);
  const [subFreq, setSubFreq] = useState<"daily" | "weekly" | "monthly">("daily");
  const [subQty, setSubQty] = useState(1);
  const [heroInView, setHeroInView] = useState(false);
  const [cartBump, setCartBump] = useState(false);

  // Add new address form state
  const [newAddrLabel, setNewAddrLabel] = useState<"Home" | "Work" | "Other">("Home");
  const [newAddrText, setNewAddrText] = useState("");
  const [newAddrZip, setNewAddrZip] = useState("");
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [newAddrLocation, setNewAddrLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);

  const [message, setMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [cartFeedback, setCartFeedback] = useState("");
  const [toastMessage, setToastMessage] = useState("");
  const desktopSearchRef = useRef<HTMLInputElement>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const previousCartCountRef = useRef(0);
  const cartBumpTimerRef = useRef<number | null>(null);
  const cartFeedbackTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastToastRef = useRef<{ message: string; timestamp: number } | null>(null);
  const navigationRestoredRef = useRef(false);
  const previousArrivalOrderIdsRef = useRef<Set<string> | null>(null);
  const autoLocationRequestRef = useRef(false);
  const deliveryAddressInitializedRef = useRef(false);
  const restoredCartUserRef = useRef<string | null>(null);

  const replaceShopNavigation = (
    update: (params: URLSearchParams) => void
  ) => {
    if (typeof window === "undefined" || !navigationRestoredRef.current) return;
    const params = new URLSearchParams(window.location.search);
    update(params);
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`
    );
  };

  const setSection = (nextSection: NavSection) => {
    setSectionState(nextSection);
    replaceShopNavigation((params) => {
      if (nextSection === "home") params.delete("section");
      else params.set("section", nextSection);
      if (nextSection !== "orders") params.delete("orderId");
      if (nextSection !== "account") params.delete("tab");
    });
  };

  const setSelectedOrderId = (orderId: string | null) => {
    setSelectedOrderIdState(orderId);
    replaceShopNavigation((params) => {
      if (orderId) {
        params.set("section", "orders");
        params.set("orderId", orderId);
      } else {
        params.delete("orderId");
      }
    });
  };

  const setAccountTab = (nextTab: AccountSubTab) => {
    setAccountTabState(nextTab);
    replaceShopNavigation((params) => {
      if (nextTab === "addresses") params.delete("tab");
      else params.set("tab", nextTab);
    });
  };

  const showToast = useCallback((toast: string) => {
    const now = Date.now();
    if (
      lastToastRef.current?.message === toast &&
      now - lastToastRef.current.timestamp < 10000
    ) {
      return;
    }
    lastToastRef.current = { message: toast, timestamp: now };
    setToastMessage(toast);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage("");
      toastTimerRef.current = null;
    }, 5000);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedSection = params.get("section");
    const restoredSection =
      requestedSection && NAV_SECTIONS.includes(requestedSection as NavSection)
        ? (requestedSection as NavSection)
        : "home";
    const requestedTab = params.get("tab");

    setSectionState(restoredSection);
    setSelectedOrderIdState(
      restoredSection === "orders" ? params.get("orderId") : null
    );
    setAccountTabState(
      requestedTab && ACCOUNT_SUB_TABS.includes(requestedTab as AccountSubTab)
        ? (requestedTab as AccountSubTab)
        : "addresses"
    );
    setOnlyOffers(restoredSection === "offers");
    navigationRestoredRef.current = true;
  }, []);

  useEffect(() => {
    if (user?.role !== "customer" || accountLoading) return;
    const arrivedOrderIds = new Set(
      orders
        .filter((order) => Boolean(order.arrivalNotifiedAt))
        .map((order) => order.id)
    );
    const previousIds = previousArrivalOrderIdsRef.current;
    if (previousIds) {
      for (const order of orders) {
        if (order.arrivalNotifiedAt && !previousIds.has(order.id)) {
          showToast(
            `Your delivery partner has arrived for order ${order.orderNumber}.`
          );
        }
      }
    }
    previousArrivalOrderIdsRef.current = arrivedOrderIds;
  }, [accountLoading, orders, showToast, user?.role]);

  useEffect(() => {
    if (user?.name) setProfileName(user.name);
  }, [user?.name]);

  const openLogin = () => {
    if (Object.values(cart).some((quantity) => quantity > 0)) {
      try {
        localStorage.setItem("kirana-storefront-pending-cart", JSON.stringify(cart));
      } catch {
        setErrorMsg("Your cart could not be saved. Please try signing in again.");
        return;
      }
    }
    router.push("/login");
  };

  const navigateToSection = (nextSection: NavSection) => {
    if (!user && (nextSection === "orders" || nextSection === "account")) {
      openLogin();
      return;
    }
    setOnlyOffers(nextSection === "offers");
    setSection(nextSection);
  };

  const loadAll = async () => {
    if (products.length === 0) setLoading(true);
    setAccountLoading(true);
    try {
      const storeParam = activeStoreId
        ? `?storeId=${encodeURIComponent(activeStoreId)}`
        : "";
      const customerDataPromise =
        user?.role === "customer"
          ? Promise.all([
              fetch("/api/storefront/orders", { cache: "no-store" }),
              fetch("/api/storefront/account", { cache: "no-store" }),
            ])
          : Promise.resolve([null, null] as const);
      const productsPath =
        user?.role === "customer"
          ? `/api/storefront/products${storeParam}`
          : `/api/storefront/preview${storeParam}`;
      const prodRes = await fetch(productsPath, {
        cache: "no-store",
      });
      if (prodRes.ok) {
        const p = await prodRes.json();
        setProducts(p.products ?? []);
        setCategories(p.categories ?? []);
        setBranches(p.branches ?? []);
        if (p.business) setStorefrontMarketing(p.business);
        if (p.business?.name) setStorefrontName(p.business.name);
        if (p.storeId && p.storeId !== activeStoreId) {
          setActiveStoreId(p.storeId);
        }
      } else {
        showToast("Unable to load the store right now. Please try again.");
      }
      setLoading(false);
      const [ordRes, accRes] = await customerDataPromise;
      if (ordRes?.ok) {
        const o = await ordRes.json();
        setOrders(o.orders ?? []);
        if (o.stores) setOrderStores(o.stores);
        if (o.business) {
          setBusiness(o.business);
        }
        if (o.invoicesByOrderId) setInvoicesByOrderId(o.invoicesByOrderId);
      }
      if (accRes?.ok) {
        const a = await accRes.json();
        setCustomerProfile(a.profile ?? null);
        setSavedAddresses(a.savedAddresses ?? []);
        setWishlistIds(a.wishlistProductIds ?? []);
        setSubscriptions(a.subscriptions ?? []);
        setPaymentHistory(a.paymentHistory ?? []);
        if (!deliveryAddressInitializedRef.current && a.savedAddresses?.[0]) {
          deliveryAddressInitializedRef.current = true;
          setDeliveryAddress(a.savedAddresses[0].address);
          setDeliveryZipcode(a.savedAddresses[0].zipcode);
          if (
            a.savedAddresses[0].latitude !== undefined &&
            a.savedAddresses[0].longitude !== undefined
          ) {
            setCustomerLocation({
              latitude: a.savedAddresses[0].latitude,
              longitude: a.savedAddresses[0].longitude,
            });
          }
        } else if (!deliveryAddressInitializedRef.current) {
          deliveryAddressInitializedRef.current = true;
        }
      }
    } catch {
      showToast("Unable to load the store right now. Please try again.");
    } finally {
      setLoading(false);
      setAccountLoading(false);
    }
  };

  useEffect(() => {
    if (user?.email && !invoiceEmailInitRef.current) {
      invoiceEmailInitRef.current = true;
      setInvoiceEmail(user.email);
    }
  }, [user?.email]);

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStoreId, user?.id, user?.role]);

  useEffect(() => {
    if (!user?.id || loading || restoredCartUserRef.current === user.id) return;
    try {
      const savedCart = localStorage.getItem("kirana-storefront-pending-cart");
      if (savedCart) {
        const parsed: unknown = JSON.parse(savedCart);
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          const restored: Record<string, number> = {};
          for (const [productId, rawQuantity] of Object.entries(parsed)) {
            const product = products.find((candidate) => candidate.id === productId);
            const quantity = Number(rawQuantity);
            if (product && Number.isInteger(quantity) && quantity > 0) {
              restored[productId] = Math.min(quantity, product.stockQuantity);
            }
          }
          setCart((current) => ({ ...restored, ...current }));
        }
        localStorage.removeItem("kirana-storefront-pending-cart");
      }
    } catch {
      setErrorMsg("Your saved cart could not be restored. Please add the items again.");
    }
    restoredCartUserRef.current = user.id;
  }, [user?.id, loading, products]);

  useEffect(() => {
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as CustomerInstallPromptEvent);
    };
    const handleInstalled = () => {
      setAppInstalled(true);
      setInstallPrompt(null);
    };
    setAppInstalled(window.matchMedia("(display-mode: standalone)").matches);
    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const handleInstallCustomerApp = async () => {
    if (!installPrompt?.prompt) {
      setInstallHelpOpen(true);
      return;
    }
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === "accepted") {
        setInstallPrompt(null);
        setAppInstalled(true);
      }
    } catch {
      setInstallHelpOpen(true);
    }
  };

  useEffect(
    () => () => {
      if (cartFeedbackTimerRef.current !== null) {
        window.clearTimeout(cartFeedbackTimerRef.current);
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    },
    []
  );

  useEffect(() => {
    if (section !== "home" || loading) {
      setHeroInView(false);
      return;
    }

    const hero = heroRef.current;
    if (!hero) return;
    if (!("IntersectionObserver" in window)) {
      setHeroInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => setHeroInView(Boolean(entry?.isIntersecting)),
      { threshold: 0.08 }
    );
    observer.observe(hero);
    return () => observer.disconnect();
  }, [section, loading]);

  useEffect(() => {
    if (user?.role !== "customer") return;
    const timer = setInterval(() => {
      fetch("/api/storefront/orders", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.orders) setOrders(d.orders);
          if (d?.invoicesByOrderId) setInvoicesByOrderId(d.invoicesByOrderId);
        })
        .catch(() => {});
    }, 10000);
    return () => clearInterval(timer);
  }, [user?.id, user?.role]);

  const currentBranch = useMemo(
    () => branches.find((b) => b.id === activeStoreId) ?? branches[0] ?? null,
    [branches, activeStoreId]
  );

  useEffect(() => {
    if (!customerLocation) {
      setRouteEtaMinutes(null);
      setRouteEtaStatus("location");
      return;
    }
    if (
      !currentBranch ||
      currentBranch.latitude === undefined ||
      currentBranch.longitude === undefined
    ) {
      setRouteEtaMinutes(null);
      setRouteEtaStatus("unavailable");
      return;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({
      fromLat: String(currentBranch.latitude),
      fromLon: String(currentBranch.longitude),
      toLat: String(customerLocation.latitude),
      toLon: String(customerLocation.longitude),
      estimateOnly: "1",
    });

    setRouteEtaMinutes(null);
    setRouteEtaStatus("loading");
    fetch(`/api/location/route?${params}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not calculate route estimate");
        const data = (await response.json()) as {
          durationSeconds?: number;
        };
        if (
          typeof data.durationSeconds !== "number" ||
          !Number.isFinite(data.durationSeconds) ||
          data.durationSeconds < 0
        ) {
          throw new Error("Route estimate response was invalid");
        }
        setRouteEtaMinutes(Math.max(1, Math.round(data.durationSeconds / 60)));
        setRouteEtaStatus("ready");
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setRouteEtaMinutes(null);
        setRouteEtaStatus("unavailable");
      });

    return () => controller.abort();
  }, [
    currentBranch?.latitude,
    currentBranch?.longitude,
    customerLocation?.latitude,
    customerLocation?.longitude,
  ]);

  const customerDistanceKm = useMemo(
    () =>
      currentBranch
        ? getDistanceKm(
            currentBranch.latitude !== undefined &&
              currentBranch.longitude !== undefined
              ? {
                  latitude: currentBranch.latitude,
                  longitude: currentBranch.longitude,
                }
              : undefined,
            customerLocation
          )
        : null,
    [currentBranch, customerLocation]
  );

  const deliveryRadiusKm = getDeliveryRadiusKm(
    currentBranch?.deliverySettings?.radiusKm
  );
  const deliveryEtaLabel =
    routeEtaStatus === "ready" && routeEtaMinutes !== null
      ? `~${routeEtaMinutes} min`
      : routeEtaStatus === "loading"
      ? "Calculating…"
      : routeEtaStatus === "unavailable"
      ? "ETA unavailable"
      : "Set location for ETA";
  const isLocationServiceable =
    customerDistanceKm !== null && customerDistanceKm <= deliveryRadiusKm;

  const handleDetectLiveLocation = () => {
    if (!("geolocation" in navigator)) {
      setLocationHint("Geolocation is not supported by your browser.");
      return;
    }
    setDetectingLocation(true);
    setLocationHint("Detecting live GPS location…");

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const detectedLocation = { latitude: lat, longitude: lon };
        setCustomerLocation(detectedLocation);
        setDeliveryZipcode("");
        const nearbyStores = branches
          .flatMap((branch) => {
            if (
              !branch.isActive ||
              !branch.acceptsOrders ||
              !branch.onlineOrderingEnabled ||
              branch.latitude === undefined ||
              branch.longitude === undefined
            ) {
              return [];
            }
            const distanceKm = getDistanceKm(
              { latitude: branch.latitude, longitude: branch.longitude },
              detectedLocation
            );
            return distanceKm === null ? [] : [{ branch, distanceKm }];
          })
          .sort((left, right) => left.distanceKm - right.distanceKm);
        const nearbyServiceableStore = nearbyStores.find(
          ({ branch, distanceKm }) =>
            distanceKm <=
            getDeliveryRadiusKm(branch.deliverySettings?.radiusKm)
        );
        if (nearbyServiceableStore) {
          setActiveStoreId(nearbyServiceableStore.branch.id);
        }

        try {
          const res = await fetch(
            `/api/location/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`
          );
          if (res.ok) {
            const data = await res.json();
            if (data.address) setDeliveryAddress(data.address);
            if (data.zipcode && /^\d{5,6}$/.test(data.zipcode)) {
              setDeliveryZipcode(data.zipcode);
            }
          }
        } catch {
          setLocationHint(
            "Location detected. Enter your delivery address or set it on the map."
          );
          setDetectingLocation(false);
          return;
        }
        setLocationHint(
          nearbyServiceableStore
            ? `Location detected. ${nearbyServiceableStore.branch.name} is ${nearbyServiceableStore.distanceKm.toFixed(1)} km away.`
            : `Location detected, but no store is within its delivery radius. Choose a map location or check another store.`
        );
        setDetectingLocation(false);
      },
      (err) => {
        setDetectingLocation(false);
        setLocationHint(
          err.code === err.PERMISSION_DENIED
            ? "Location permission denied. Set your location on the map or choose a saved address."
            : "GPS unavailable. Set your location on the map or choose a saved address."
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 }
    );
  };

  useEffect(() => {
    if (
      loading ||
      !user ||
      user.role !== "customer" ||
      branches.length === 0 ||
      autoLocationRequestRef.current
    ) {
      return;
    }

    autoLocationRequestRef.current = true;
    if (customerLocation) {
      setLocationHint("Using your saved delivery location.");
      return;
    }
    handleDetectLiveLocation();
    // Request location once after customer storefront data is ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user?.id, user?.role, branches.length, customerLocation]);

  // Filtered products for Categories & Search views
  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products
      .filter((p) => (selectedCategory ? p.categoryId === selectedCategory : true))
      .filter((p) => (onlyInStock ? p.stockQuantity > 0 : true))
      .filter((p) => (onlyOffers ? p.mrpPaise > p.sellingPricePaise : true))
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q)
        );
      });

    if (sortBy === "price_asc") {
      return [...list].sort((a, b) => a.sellingPricePaise - b.sellingPricePaise);
    }
    if (sortBy === "discount_desc") {
      return [...list].sort((a, b) => {
        const da = a.mrpPaise > 0 ? (a.mrpPaise - a.sellingPricePaise) / a.mrpPaise : 0;
        const db = b.mrpPaise > 0 ? (b.mrpPaise - b.sellingPricePaise) / b.mrpPaise : 0;
        return db - da;
      });
    }
    return list;
  }, [products, selectedCategory, onlyInStock, onlyOffers, search, sortBy]);

  const visibleOrders = useMemo(
    () =>
      orders.filter((order) => {
        if (orderFilter === "all") return true;
        if (orderFilter === "delivered") return order.status === "delivered";
        const isCancelled = ["cancelled", "rejected", "failed"].includes(
          order.status
        );
        if (orderFilter === "cancelled") return isCancelled;
        return order.status !== "delivered" && !isCancelled;
      }),
    [orders, orderFilter]
  );
  const selectedOrder = useMemo(
    () => orders.find((order) => order.id === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  // Curated Home sections from live backend catalog & real customer orders
  const todaysOffers = useMemo(
    () =>
      products
        .filter((p) => p.mrpPaise > p.sellingPricePaise && p.stockQuantity > 0)
        .sort(
          (a, b) =>
            (b.mrpPaise - b.sellingPricePaise) / b.mrpPaise -
            (a.mrpPaise - a.sellingPricePaise) / a.mrpPaise
        )
        .slice(0, 8),
    [products]
  );

  const recentlyPurchased = useMemo(() => {
    const ids = new Set<string>();
    for (const o of orders) {
      for (const it of o.items) ids.add(it.productId);
    }
    return products.filter((p) => ids.has(p.id)).slice(0, 8);
  }, [orders, products]);

  const monthlyEssentials = useMemo(
    () =>
      products
        .filter(
          (p) =>
            p.categoryName.toLowerCase().includes("rice") ||
            p.categoryName.toLowerCase().includes("atta") ||
            p.categoryName.toLowerCase().includes("oil") ||
            p.categoryName.toLowerCase().includes("household")
        )
        .slice(0, 8),
    [products]
  );

  const cartItems = useMemo(() => {
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([productId, qty]) => {
        const product = products.find((p) => p.id === productId);
        return product ? { product, qty } : null;
      })
      .filter((x): x is { product: StorefrontProduct; qty: number } => Boolean(x));
  }, [cart, products]);

  const totalItemCount = cartItems.reduce((a, c) => a + c.qty, 0);
  useEffect(() => {
    if (totalItemCount > previousCartCountRef.current) {
      setCartBump(true);
      if (cartBumpTimerRef.current !== null) {
        window.clearTimeout(cartBumpTimerRef.current);
      }
      cartBumpTimerRef.current = window.setTimeout(() => {
        setCartBump(false);
        cartBumpTimerRef.current = null;
      }, 450);
    } else if (totalItemCount < previousCartCountRef.current) {
      setCartBump(false);
      if (cartBumpTimerRef.current !== null) {
        window.clearTimeout(cartBumpTimerRef.current);
        cartBumpTimerRef.current = null;
      }
    }
    previousCartCountRef.current = totalItemCount;
  }, [totalItemCount]);

  useEffect(
    () => () => {
      if (cartBumpTimerRef.current !== null) {
        window.clearTimeout(cartBumpTimerRef.current);
      }
    },
    []
  );
  const subtotalPaise = cartItems.reduce(
    (sum, item) => sum + item.product.sellingPricePaise * item.qty,
    0
  );
  const mrpTotalPaise = cartItems.reduce(
    (sum, item) =>
      sum + Math.max(item.product.mrpPaise, item.product.sellingPricePaise) * item.qty,
    0
  );
  const mrpSavingsPaise = Math.max(0, mrpTotalPaise - subtotalPaise);

  const storefrontCoupons = useMemo(
    () =>
      getStorefrontCoupons(storefrontMarketing ?? business).filter(
        (coupon) => coupon.isActive
      ),
    [storefrontMarketing, business]
  );
  const couponDiscountPaise = useMemo(() => {
    const coupon = storefrontCoupons.find(
      (item) => item.code === appliedCoupon
    );
    if (!coupon) return 0;
    return calculateCouponDiscountPaise(coupon, subtotalPaise) ?? 0;
  }, [appliedCoupon, subtotalPaise, storefrontCoupons]);

  const netSubtotalPaise = Math.max(0, subtotalPaise - couponDiscountPaise);
  const baseDeliveryCharge =
    currentBranch?.deliverySettings?.baseDeliveryFeePaise ?? 2500;
  const freeDeliveryAbovePaise =
    currentBranch?.deliverySettings?.freeDeliveryAbovePaise ?? 50000;
  const deliveryChargePaise =
    netSubtotalPaise === 0 || netSubtotalPaise >= freeDeliveryAbovePaise
      ? 0
      : baseDeliveryCharge;
  const grandTotalPaise = netSubtotalPaise + deliveryChargePaise;

  const addOne = (p: StorefrontProduct) => {
    setCart((prev) => ({
      ...prev,
      [p.id]: Math.min(p.stockQuantity, (prev[p.id] ?? 0) + 1),
    }));
    setCartFeedback(p.name);
    if (cartFeedbackTimerRef.current !== null) {
      window.clearTimeout(cartFeedbackTimerRef.current);
    }
    cartFeedbackTimerRef.current = window.setTimeout(() => {
      setCartFeedback("");
      cartFeedbackTimerRef.current = null;
    }, 2400);
  };
  const decOne = (productId: string) => {
    setCart((prev) => ({
      ...prev,
      [productId]: Math.max(0, (prev[productId] ?? 0) - 1),
    }));
  };

  const applyCouponCode = (value: string) => {
    setErrorMsg("");
    const code = value.trim().toUpperCase();
    if (!code) {
      setAppliedCoupon("");
      return;
    }
    const coupon = storefrontCoupons.find((item) => item.code === code);
    if (!coupon) {
      const availableCodes = storefrontCoupons.map((item) => item.code).join(", ");
      setErrorMsg(
        availableCodes
          ? `Invalid coupon "${code}". Available offers: ${availableCodes}.`
          : `Coupon "${code}" is not available.`
      );
      return;
    }
    const discount = calculateCouponDiscountPaise(coupon, subtotalPaise);
    if (discount === null) {
      setErrorMsg(
        `${code} requires a minimum cart value of ${formatINR(coupon.minOrderAmountPaise)}.`
      );
      return;
    }
    if (discount === 0) {
      setErrorMsg("Add products to your cart before applying a coupon.");
      return;
    }
    setCouponInput(code);
    setAppliedCoupon(code);
    setMessage(`Coupon ${code} applied!`);
  };

  const handleApplyCoupon = () => {
    applyCouponCode(couponInput);
  };

  const submitConfirmedOrder = async (onlinePayment?: VerifiedOnlinePayment) => {
    setSubmitting(true);
    setMessage("");
    setErrorMsg("");
    try {
      const res = await fetch("/api/storefront/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: activeStoreId || branches[0]?.id,
          deliveryAddress,
          deliveryZipcode: deliveryZipcode.trim(),
          customerLocation: customerLocation ?? undefined,
          deliveryInstructions,
          couponCode: appliedCoupon || undefined,
          invoiceEmail: invoiceEmail.trim() || undefined,
          paymentMethod,
          onlinePayment,
          items: cartItems.map((c) => ({
            productId: c.product.id,
            quantity: c.qty,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not place order");
        return;
      }
      setPaymentSession(null);
      setCart({});
      setAppliedCoupon("");
      setCouponInput("");
      setDeliveryInstructions("");
      setCartStep(1);
      setSection("orders");
      const baseMsg = `Order ${data.order.orderNumber} confirmed${
        data.order.paymentTransactionId
          ? ` (Paid · Txn ${data.order.paymentTransactionId})`
          : ""
      }${
        data.order.paymentMethod === "prepaid_online"
          ? `! Share OTP ${data.order.deliveryOtp} with your delivery partner.`
          : "!"
      }`;
      setMessage(
        data.emailNotification?.message
          ? `${baseMsg} ${data.emailNotification.message}`
          : baseMsg
      );
      await loadAll();
    } finally {
      setSubmitting(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openLogin();
      return;
    }
    if (cartItems.length === 0) return;

    if (paymentMethod === "prepaid_online") {
      setSubmitting(true);
      setErrorMsg("");
      try {
        const res = await fetch("/api/payments/create-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            storeId: activeStoreId || branches[0]?.id,
            deliveryZipcode: deliveryZipcode.trim(),
            customerLocation: customerLocation ?? undefined,
            couponCode: appliedCoupon || undefined,
            items: cartItems.map((c) => ({
              productId: c.product.id,
              quantity: c.qty,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setErrorMsg(data.error || "Could not initialize online payment");
          return;
        }
        setPaymentSession(data);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    await submitConfirmedOrder();
  };

  const handleQuickEmailOrderInvoice = async (orderId: string) => {
    setEmailingOrderId(orderId);
    setMessage("");
    setErrorMsg("");
    try {
      const res = await fetch("/api/invoices/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "order", orderId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not send invoice email.");
        return;
      }
      if (!data.sent) {
        setErrorMsg(data.message || "Invoice email was not sent.");
        return;
      }
      setMessage(data.message || "Invoice email sent.");
    } catch {
      setErrorMsg("Network error while sending invoice email.");
    } finally {
      setEmailingOrderId(null);
    }
  };

  const handleReorder = (ord: DeliveryOrder) => {
    const nextCart: Record<string, number> = { ...cart };
    for (const it of ord.items) {
      const prod = products.find((p) => p.id === it.productId);
      if (prod && prod.stockQuantity > 0) {
        nextCart[it.productId] = Math.min(
          prod.stockQuantity,
          (nextCart[it.productId] ?? 0) + it.quantity
        );
      }
    }
    setCart(nextCart);
    setMessage(`Added items from ${ord.orderNumber} to your cart.`);
    setSection("home");
  };

  const handleCancelOrder = async (orderId: string) => {
    const res = await fetch("/api/storefront/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId, reason: "Cancelled by customer" }),
    });
    if (res.ok) {
      setMessage("Order cancelled and stock restored.");
      await loadAll();
    }
  };

  const getOrderRatingDraft = (order: DeliveryOrder) =>
    ratingDrafts[order.id] ?? {
      orderRating: order.customerRating?.orderRating ?? 0,
      deliveryPersonRating: order.customerRating?.deliveryPersonRating ?? 0,
      feedback: order.customerRating?.feedback ?? "",
    };

  const updateOrderRatingDraft = (
    order: DeliveryOrder,
    updates: Partial<{
      orderRating: number;
      deliveryPersonRating: number;
      feedback: string;
    }>
  ) =>
    setRatingDrafts((current) => ({
      ...current,
      [order.id]: {
        ...(current[order.id] ?? {
          orderRating: order.customerRating?.orderRating ?? 0,
          deliveryPersonRating:
            order.customerRating?.deliveryPersonRating ?? 0,
          feedback: order.customerRating?.feedback ?? "",
        }),
        ...updates,
      },
    }));

  const handleSubmitOrderRating = async (order: DeliveryOrder) => {
    const draft = getOrderRatingDraft(order);
    if (
      draft.orderRating < 1 ||
      (order.deliveryPersonId && draft.deliveryPersonRating < 1)
    ) {
      setErrorMsg("Please rate your order and delivery person before submitting.");
      return;
    }

    setSavingRatingOrderId(order.id);
    setErrorMsg("");
    setMessage("");
    try {
      const res = await fetch("/api/storefront/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rate",
          orderId: order.id,
          orderRating: draft.orderRating,
          deliveryPersonRating: order.deliveryPersonId
            ? draft.deliveryPersonRating
            : undefined,
          feedback: draft.feedback,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Could not save your rating. Please try again.");
        return;
      }
      setOrders((current) =>
        current.map((item) =>
          item.id === order.id
            ? { ...item, customerRating: data.customerRating }
            : item
        )
      );
      setMessage("Thanks for rating your order and delivery person.");
    } catch {
      setErrorMsg("Network error while saving your rating. Please try again.");
    } finally {
      setSavingRatingOrderId(null);
    }
  };

  const renderOrderRatingForm = (order: DeliveryOrder) => {
    if (
      order.status !== "delivered" ||
      expandedRatingOrderId !== order.id
    ) {
      return null;
    }

    const draft = getOrderRatingDraft(order);
    return (
      <div
        id="order-rating"
        className="space-y-3 border-t border-amber-100 bg-amber-50/60 p-4 sm:p-5"
      >
        <div>
          <h3 className="text-sm font-extrabold text-[#202820]">
            Rate your delivery
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Share your experience with this order
            {order.deliveryPersonName ? ` and ${order.deliveryPersonName}` : ""}.
          </p>
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          {(
            [
              { key: "orderRating", label: "Order" },
              ...(order.deliveryPersonId
                ? [
                    {
                      key: "deliveryPersonRating" as const,
                      label: "Delivery person",
                    },
                  ]
                : []),
            ] as const
          ).map((group) => {
            const value =
              group.key === "orderRating"
                ? draft.orderRating
                : draft.deliveryPersonRating;
            return (
              <div key={group.key}>
                <div className="mb-1 text-xs font-bold text-[#202820]">
                  {group.label}
                </div>
                <div className="flex gap-1">
                  {Array.from({ length: 5 }, (_, index) => {
                    const rating = index + 1;
                    const selected = rating <= value;
                    return (
                      <button
                        key={rating}
                        type="button"
                        aria-label={`Rate ${group.label.toLowerCase()} ${rating} out of 5 stars`}
                        aria-pressed={selected}
                        onClick={() =>
                          updateOrderRatingDraft(order, {
                            [group.key]: rating,
                          })
                        }
                        className="rounded p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500"
                      >
                        <Star
                          className={`h-6 w-6 ${
                            selected
                              ? "fill-amber-400 text-amber-400"
                              : "text-slate-300"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        <textarea
          value={draft.feedback}
          onChange={(event) =>
            updateOrderRatingDraft(order, { feedback: event.target.value })
          }
          maxLength={300}
          rows={2}
          placeholder="Optional feedback (up to 300 characters)"
          aria-label="Optional order feedback"
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-[#202820] outline-none focus:border-[#168447]"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          {order.customerRating && (
            <span className="text-[11px] font-semibold text-slate-600">
              Last rated{" "}
              {new Date(order.customerRating.ratedAt).toLocaleDateString("en-IN")}
            </span>
          )}
          <button
            type="button"
            disabled={
              savingRatingOrderId === order.id ||
              draft.orderRating < 1 ||
              Boolean(order.deliveryPersonId && draft.deliveryPersonRating < 1)
            }
            onClick={() => handleSubmitOrderRating(order)}
            className="rounded-lg bg-[#168447] px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {savingRatingOrderId === order.id
              ? "Saving rating..."
              : order.customerRating
                ? "Update rating"
                : "Submit rating"}
          </button>
        </div>
      </div>
    );
  };

  const mutateAccount = async (payload: Record<string, unknown>) => {
    if (!user) {
      openLogin();
      return false;
    }
    setErrorMsg("");
    const res = await fetch("/api/storefront/account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || "Could not update account");
      return false;
    }
    setSavedAddresses(data.savedAddresses ?? []);
    setCustomerProfile(data.profile ?? customerProfile);
    setWishlistIds(data.wishlistProductIds ?? []);
    setSubscriptions(data.subscriptions ?? []);
    return true;
  };

  const startSubscriptionCheckout = async () => {
    if (!subscriptionProduct) return;
    if (deliveryAddress.trim().length < 5) {
      setErrorMsg("Enter a valid delivery address before subscribing.");
      return;
    }
    if (!isLocationServiceable) {
      setErrorMsg(
        customerDistanceKm === null
          ? "Detect your location or set it on the map to check delivery coverage."
          : `Your location is outside ${deliveryRadiusKm} km of ${currentBranch?.name ?? "the store"}.`
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/payments/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purpose: "subscription",
          storeId: activeStoreId || branches[0]?.id,
          deliveryZipcode: deliveryZipcode.trim(),
          customerLocation: customerLocation ?? undefined,
          productId: subscriptionProduct.id,
          quantity: subQty,
          frequency: subFreq,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not initialize subscription payment.");
      } else {
        setPaymentSession(data);
      }
    } catch {
      setErrorMsg("Network error while starting subscription payment.");
    } finally {
      setSubmitting(false);
    }
  };

  const completeSubscription = async (onlinePayment: VerifiedOnlinePayment) => {
    if (!subscriptionProduct) return;
    setSubmitting(true);
    try {
      const ok = await mutateAccount({
        action: "create_subscription",
        storeId: activeStoreId || branches[0]?.id,
        productId: subscriptionProduct.id,
        quantity: subQty,
        frequency: subFreq,
        deliveryAddress,
        deliveryZipcode,
        customerLocation: customerLocation ?? undefined,
        onlinePayment,
      });
      if (ok) {
        setPaymentSession(null);
        setSubscriptionProduct(null);
        setAccountTab("subscriptions");
        setSection("account");
        setMessage("First delivery paid. Subscription plan scheduled successfully.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const renderCartSection = () => (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="kp-motion-card flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#168447]/10 text-[#168447]">
            <ShoppingCart className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-lg font-extrabold text-[#202820]">
              Shopping Cart ({totalItemCount})
            </h1>
            <p className="text-xs text-[#202820]/65">
              {cartStep === 1
                ? "Step 1 of 2 · Review items & apply offer coupons"
                : "Step 2 of 2 · Confirm delivery address, payment & GST invoice email"}
            </p>
          </div>
        </div>

        {/* Step Pills */}
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setCartStep(1)}
            className={`rounded-full px-3 py-1.5 font-bold transition ${
              cartStep === 1
                ? "bg-[#168447] text-white"
                : "border border-slate-200 bg-[#F4F7F4] text-[#202820]"
            }`}
          >
            1. Cart Items
          </button>
          <ChevronRight className="h-4 w-4 text-slate-400" />
          <button
            type="button"
            disabled={cartItems.length === 0}
            onClick={() => setCartStep(2)}
            className={`rounded-full px-3 py-1.5 font-bold transition disabled:opacity-40 ${
              cartStep === 2
                ? "bg-[#168447] text-white"
                : "border border-slate-200 bg-[#F4F7F4] text-[#202820]"
            }`}
          >
            2. Delivery &amp; Checkout
          </button>
        </div>
      </div>

      {cartItems.length === 0 ? (
        <div className="rounded-[14px] border border-slate-200 bg-white p-10 text-center">
          <span className="kp-empty-cart-icon mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-3xl bg-[#e8f4b7] text-[#168447]">
            <ShoppingCart className="h-10 w-10" />
          </span>
          <p className="text-sm font-semibold text-slate-500">
            Your shopping cart is empty.
          </p>
          <button
            type="button"
            onClick={() => setSection("home")}
            className="mt-4 inline-flex items-center gap-1.5 rounded-[10px] bg-[#168447] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#126b39]"
          >
            Browse Groceries
          </button>
        </div>
      ) : cartStep === 1 ? (
        <div className="kp-page-enter grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Step 1: Cart Items + Coupon */}
          <div className="space-y-3 rounded-[14px] border border-slate-200 bg-white p-4 lg:col-span-7">
            {/* Free Delivery Progress */}
            <div className="rounded-[10px] bg-[#F4F7F4] p-3 text-xs">
              <div className="flex justify-between font-semibold text-[#202820]">
                {netSubtotalPaise >= 50000 ? (
                  <span className="text-[#168447]">Free delivery unlocked on this order</span>
                ) : (
                  <span>
                    Add <strong>{formatINR(50000 - netSubtotalPaise)}</strong> more for free delivery
                  </span>
                )}
                <span>{Math.min(100, Math.round((netSubtotalPaise / 50000) * 100))}%</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-[#168447] transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((netSubtotalPaise / 50000) * 100))}%`,
                  }}
                />
              </div>
            </div>

            <div className="space-y-2 text-xs">
              {cartItems.map(({ product, qty }) => (
                <div
                  key={product.id}
                  className="kp-motion-card flex items-center justify-between gap-3 rounded-[10px] border border-slate-100 bg-[#F4F7F4] px-3 py-2.5"
                >
                  <img
                    src={getProductImageUrl(product)}
                    alt={product.name}
                    className="h-12 w-12 shrink-0 rounded-[8px] border border-slate-200 bg-white object-contain p-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold text-[#202820]">{product.name}</div>
                    <div className="text-[11px] text-[#202820]/60">
                      {formatINR(product.sellingPricePaise)} / {product.unit}
                    </div>
                  </div>
                  <div className="flex items-center rounded-[8px] bg-[#168447] text-white">
                    <button
                      type="button"
                      onClick={() => decOne(product.id)}
                      className="px-2 py-1.5"
                      aria-label="Remove one"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span key={qty} className="kp-quantity-pop min-w-[24px] text-center text-xs font-bold">{qty}</span>
                    <button
                      type="button"
                      disabled={qty >= product.stockQuantity}
                      onClick={() => addOne(product)}
                      className="px-2 py-1.5 disabled:opacity-40"
                      aria-label="Add one"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <span className="w-20 text-right text-sm font-extrabold text-[#202820]">
                    {formatINR(product.sellingPricePaise * qty)}
                  </span>
                </div>
              ))}
            </div>

            {/* Coupon */}
            <div className="flex gap-2 border-t border-slate-100 pt-3 text-xs">
              <div className="relative flex-1">
                <Tag className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#F59E0B]" />
                <input
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Enter coupon code"
                  className="w-full rounded-[10px] border border-slate-300 py-2 pr-2 pl-8 font-mono text-xs uppercase"
                />
              </div>
              <button
                type="button"
                onClick={handleApplyCoupon}
                className="rounded-[10px] border border-[#168447] px-4 py-2 font-bold text-[#168447] hover:bg-[#168447] hover:text-white"
              >
                Apply
              </button>
            </div>
          </div>

          {/* Step 1 Summary */}
          <div className="flex flex-col justify-between space-y-4 rounded-[14px] border border-slate-200 bg-white p-4 lg:col-span-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h2 className="text-sm font-extrabold text-[#202820]">Order Summary</h2>
                {mrpSavingsPaise + couponDiscountPaise > 0 && (
                  <span className="rounded-full bg-[#F59E0B]/20 px-2.5 py-0.5 text-[10px] font-bold text-[#202820]">
                    Save {formatINR(mrpSavingsPaise + couponDiscountPaise)}
                  </span>
                )}
              </div>

              <div className="space-y-1.5 rounded-[10px] bg-[#F4F7F4] p-3 text-xs">
                <div className="flex justify-between text-[#202820]/75">
                  <span>Items Subtotal</span>
                  <span>{formatINR(subtotalPaise)}</span>
                </div>
                {couponDiscountPaise > 0 && (
                  <div className="flex justify-between font-semibold text-[#168447]">
                    <span>Coupon ({appliedCoupon})</span>
                    <span>-{formatINR(couponDiscountPaise)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#202820]/75">
                  <span>Estimated Delivery Fee</span>
                  <span className={deliveryChargePaise === 0 ? "font-bold text-[#168447]" : ""}>
                    {deliveryChargePaise === 0 ? "FREE" : formatINR(deliveryChargePaise)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-extrabold text-[#202820]">
                  <span>Total Payable</span>
                  <span key={grandTotalPaise} className="kp-quantity-pop">{formatINR(grandTotalPaise)}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setCartStep(2)}
                className="kp-action flex w-full items-center justify-center gap-2 rounded-[12px] bg-[#168447] py-3 text-sm font-bold text-white transition hover:bg-[#126b39]"
              >
                Proceed to Delivery &amp; Payment <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setSection("home")}
                className="w-full rounded-[12px] border border-slate-200 py-2.5 text-xs font-bold text-[#202820] hover:bg-[#F4F7F4]"
              >
                ← Continue Shopping
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Step 2: Delivery Address, Payment & Checkout */
        <form
          onSubmit={handlePlaceOrder}
          className="kp-page-enter grid grid-cols-1 gap-4 lg:grid-cols-12"
        >
          <div className="space-y-3 rounded-[14px] border border-slate-200 bg-white p-4 text-xs lg:col-span-7">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <span className="text-sm font-extrabold text-[#202820]">
                Delivery Address &amp; Payment
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowMapPicker(true)}
                  className="inline-flex items-center gap-1 font-bold text-[#168447] hover:underline"
                >
                  <MapIcon className="h-3.5 w-3.5" /> Set on Map
                </button>
                <button
                  type="button"
                  onClick={handleDetectLiveLocation}
                  disabled={detectingLocation}
                  className="inline-flex items-center gap-1 font-bold text-[#202820] hover:underline"
                >
                  <LocateFixed className="h-3.5 w-3.5 text-[#168447]" /> GPS
                </button>
              </div>
            </div>

            {savedAddresses.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {savedAddresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => {
                      setDeliveryAddress(addr.address);
                      setDeliveryZipcode(addr.zipcode);
                      setCustomerLocation(
                        addr.latitude !== undefined &&
                          addr.longitude !== undefined
                          ? {
                              latitude: addr.latitude,
                              longitude: addr.longitude,
                            }
                          : null
                      );
                    }}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                      deliveryAddress === addr.address
                        ? "border-[#168447] bg-[#168447] text-white"
                        : "border-slate-200 bg-[#F4F7F4] text-[#202820]"
                    }`}
                  >
                    {addr.label}
                  </button>
                ))}
              </div>
            )}

            {locationHint && (
              <div className="rounded-[10px] bg-[#F4F7F4] px-2.5 py-1.5 text-[11px] text-[#202820]">
                {locationHint}
              </div>
            )}

            <input
              value={deliveryInstructions}
              onChange={(e) => setDeliveryInstructions(e.target.value)}
              placeholder="Delivery note (optional)"
              className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2 text-xs"
            />

            <div
              className={`flex items-center gap-1 text-[11px] font-semibold ${
                isLocationServiceable ? "text-[#168447]" : "text-rose-700"
              }`}
              role="status"
            >
              {isLocationServiceable ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Delivery available within {deliveryRadiusKm} km of{" "}
                  {currentBranch?.name} ({customerDistanceKm?.toFixed(1)} km away)
                </>
              ) : (
                <>
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {customerDistanceKm === null
                    ? currentBranch?.latitude === undefined ||
                      currentBranch.longitude === undefined
                      ? "Store map location is not configured."
                      : "Detect your location or set it on the map to check delivery."
                    : `Outside ${deliveryRadiusKm} km of ${currentBranch?.name}. Choose another store or delivery location.`}
                </>
              )}
            </div>

            <textarea
              required
              rows={2}
              value={deliveryAddress}
              onChange={(e) => {
                setDeliveryAddress(e.target.value);
                setCustomerLocation(null);
                setDeliveryZipcode("");
              }}
              placeholder="Flat / House No., Street, Landmark"
              className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2 text-xs"
            />

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#202820]/70">
                Payment Method
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "cod", label: "Cash (COD)" },
                    { id: "upi_on_delivery", label: "UPI Delivery" },
                    { id: "prepaid_online", label: "Pay Online" },
                  ] as const
                ).map((pm) => (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setPaymentMethod(pm.id)}
                    className={`rounded-[10px] border py-2 text-[11px] font-bold transition ${
                      paymentMethod === pm.id
                        ? "border-[#168447] bg-[#168447]/10 text-[#168447]"
                        : "border-slate-200 text-[#202820]/75 hover:bg-[#F4F7F4]"
                    }`}
                  >
                    {pm.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#202820]/70">
                Email for GST Invoice
              </label>
              <input
                type="email"
                value={invoiceEmail}
                onChange={(e) => setInvoiceEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-[10px] border border-slate-300 px-2.5 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-col justify-between space-y-4 rounded-[14px] border border-slate-200 bg-white p-4 lg:col-span-5">
            <div className="space-y-3">
              <h2 className="border-b border-slate-100 pb-2 text-sm font-extrabold text-[#202820]">
                Final Bill Breakdown ({totalItemCount} items)
              </h2>
              <div className="space-y-1.5 rounded-[10px] bg-[#F4F7F4] p-3 text-xs">
                <div className="flex justify-between text-[#202820]/75">
                  <span>Items Subtotal</span>
                  <span>{formatINR(subtotalPaise)}</span>
                </div>
                {couponDiscountPaise > 0 && (
                  <div className="flex justify-between font-semibold text-[#168447]">
                    <span>Coupon ({appliedCoupon})</span>
                    <span>-{formatINR(couponDiscountPaise)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#202820]/75">
                  <span>Delivery Fee</span>
                  <span className={deliveryChargePaise === 0 ? "font-bold text-[#168447]" : ""}>
                    {deliveryChargePaise === 0 ? "FREE" : formatINR(deliveryChargePaise)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-extrabold text-[#202820]">
                  <span>Total Payable</span>
                  <span>{formatINR(grandTotalPaise)}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="submit"
                disabled={
                  cartItems.length === 0 || submitting || !isLocationServiceable
                }
                className="kp-action flex w-full items-center justify-center gap-2 rounded-[12px] bg-[#168447] py-3 text-sm font-bold text-white transition hover:bg-[#126b39] disabled:bg-slate-200 disabled:text-slate-500"
              >
                {!isLocationServiceable
                  ? customerDistanceKm === null
                    ? "Set Delivery Location"
                    : "Outside Delivery Radius"
                  : submitting
                  ? "Placing Order…"
                  : !user
                  ? `Sign in to place order · ${formatINR(grandTotalPaise)}`
                  : `Place Order · ${formatINR(grandTotalPaise)}`}
              </button>
              <button
                type="button"
                onClick={() => setCartStep(1)}
                className="w-full rounded-[12px] border border-slate-200 py-2.5 text-xs font-bold text-[#202820] hover:bg-[#F4F7F4]"
              >
                ← Back to Cart Items
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );

  const notifications = useMemo(() => {
    const items: Array<{ id: string; title: string; subtitle: string }> = orders
      .slice()
      .sort(
        (left, right) =>
          Number(Boolean(right.arrivalNotifiedAt)) -
          Number(Boolean(left.arrivalNotifiedAt))
      )
      .slice(0, 3)
      .map((o) => ({
        id: o.id,
        title: o.arrivalNotifiedAt
          ? `Delivery partner arrived · ${o.orderNumber}`
          : `Order ${o.orderNumber} · ${o.status.replace(/_/g, " ").toUpperCase()}`,
        subtitle:
          o.arrivalNotifiedAt
            ? "Your delivery person has arrived"
            : o.status === "delivered"
            ? "Delivered safely"
            : o.paymentMethod === "prepaid_online"
            ? `Delivery OTP ${o.deliveryOtp}`
            : "Delivery updates will appear here",
      }));
    items.push(
      ...storefrontCoupons.slice(0, 3).map((coupon) => ({
        id: `offer_${coupon.id}`,
        title: `Store offer: Use ${coupon.code}`,
        subtitle: coupon.title,
      }))
    );
    return items;
  }, [orders, storefrontCoupons]);

  const isAccountLayout = section === "account" || section === "orders";

  return (
    <div
      className={`min-h-screen pb-28 text-[#202820] lg:pb-8 ${
        section === "orders" ? "bg-[#eef1f7]" : "bg-[#f7f6ef]"
      }`}
    >

      {/* Customer storefront header */}
      <header
        className={`sticky top-0 z-30 shadow-sm ${
          section === "orders" ? "hidden" : ""
        }`}
      >
        <div className="bg-[#173b2b] text-white">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-3 py-2.5 sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setSection("home")}
                className="kp-action kp-brand-link flex shrink-0 items-center gap-2.5 text-left"
              >
                <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl bg-white text-[#173b2b]">
                  {storefrontMarketing?.logoUrl ? (
                    <img
                      src={storefrontMarketing.logoUrl}
                      alt=""
                      className="h-full w-full object-contain p-1"
                    />
                  ) : (
                    <ShoppingCart className="kp-brand-cart h-6 w-6" />
                  )}
                </span>
                <span>
                  <span className="block text-lg font-extrabold leading-tight tracking-tight">
                    {storefrontMarketing?.name || storefrontName || "KiranaPro"}
                  </span>
                  <span className="block text-[10px] font-medium italic leading-tight text-white/85">
                    Fresh Groceries Delivered
                  </span>
                </span>
              </button>

              <span className="hidden h-9 border-l border-white/30 lg:block" />

              <button
                type="button"
                onClick={() => setShowMapPicker(true)}
                className="hidden min-w-0 items-center gap-1.5 rounded-lg px-2 py-2 text-left text-xs font-semibold text-white hover:bg-white/10 md:flex"
              >
                <span className="flex min-w-0 max-w-[220px] flex-col gap-0.5">
                  <span className="flex items-center gap-1.5 text-xl font-black leading-tight tracking-tight sm:text-2xl">
                    <Clock className="h-5 w-5 shrink-0 text-amber-300" />
                    {deliveryEtaLabel}
                  </span>
                  <span className="flex min-w-0 items-center gap-1 text-[10px] font-medium text-white/80">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {deliveryAddress ||
                        (customerLocation
                          ? "Delivery location selected"
                          : "Choose delivery location")}
                    </span>
                  </span>
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>

            <nav
              className="hidden items-center gap-1 lg:flex"
              aria-label="Customer navigation"
            >
              {(
                [
                  { id: "home", label: "Home", icon: Home },
                  { id: "categories", label: "Categories", icon: LayoutGrid },
                  { id: "offers", label: "Offers", icon: Tag },
                  { id: "search", label: "Search", icon: Search },
                  { id: "orders", label: "My Orders", icon: Package },
                  { id: "account", label: "Profile", icon: User },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateToSection(item.id)}
                    className={`kp-nav-link inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold transition ${
                      section === item.id
                        ? "bg-white text-[#173b2b]"
                        : "text-white hover:bg-white/10"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                    {item.id === "orders" && orders.length > 0 && (
                      <span>({orders.length})</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>

        <div
          className={`border-b ${
            isAccountLayout
              ? "border-white/20 bg-[#173b2b] text-white"
              : "border-slate-200 bg-white"
          }`}
        >
          <div className="mx-auto flex max-w-[1440px] items-center justify-end gap-2 px-3 py-2.5 sm:px-5 lg:justify-start">
            {isAccountLayout && (
              <button
                type="button"
                onClick={() => setShowMapPicker(true)}
                className="hidden shrink-0 items-center gap-1.5 rounded-full px-2 py-2 text-xs font-semibold text-white hover:bg-white/10 md:inline-flex"
              >
                <MapPin className="h-4 w-4" />
                <span className="max-w-[150px] truncate">
                  {deliveryAddress ||
                    (customerLocation
                      ? "Delivery location selected"
                      : "Choose delivery location")}
                </span>
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            )}
            <div className="relative min-w-0 flex-1">
              <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#168447]" />
              <input
                ref={desktopSearchRef}
                type="text"
                value={search}
                onFocus={() => {
                  if (section !== "categories") {
                    setOnlyOffers(false);
                    setSection("search");
                  }
                }}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (section !== "categories") {
                    setOnlyOffers(false);
                    setSection("search");
                  }
                }}
                placeholder="Search groceries..."
                className="w-full rounded-full border border-slate-200 bg-[#F4F7F4] py-2.5 pr-4 pl-10 text-sm outline-none focus:border-[#168447] focus:bg-white"
              />
            </div>

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShowNotifications((v) => !v)}
                aria-label={`Notifications (${notifications.length})`}
                aria-expanded={showNotifications}
                className="relative rounded-full border border-slate-200 bg-white p-2.5 text-[#202820] hover:bg-[#F4F7F4]"
              >
                <Bell className="h-4 w-4" />
                {notifications.length > 0 && (
                  <span key={notifications.length} className="kp-quantity-pop absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">
                    {notifications.length}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="kp-modal-enter absolute right-0 z-40 mt-2 w-72 rounded-[12px] border border-slate-200 bg-white p-3 text-[#202820] shadow-lg">
                  <div className="mb-2 flex items-center justify-between text-xs font-bold">
                    <span>Notifications</span>
                    <button
                      type="button"
                      onClick={() => setShowNotifications(false)}
                      aria-label="Close notifications"
                      className="text-slate-400"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="space-y-2">
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-[10px] bg-[#F4F7F4] p-2 text-[11px]"
                      >
                        <div className="font-bold text-[#202820]">{n.title}</div>
                        <div className="text-[#202820]/70">{n.subtitle}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setCartStep(1);
                setSection("cart");
              }}
              className={`kp-action inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2.5 text-xs font-bold text-white ${
                isAccountLayout
                  ? "border border-white/60 bg-transparent hover:bg-white/10"
                  : "bg-[#168447] hover:bg-[#126b39]"
              }`}
            >
              <ShoppingCart className={`h-4 w-4 ${cartBump ? "kp-cart-bump" : ""}`} />
              <span>Cart ({totalItemCount})</span>
              {totalItemCount > 0 && (
                <span className="hidden text-[10px] text-white/85 sm:inline">
                  {formatINR(grandTotalPaise)}
                </span>
              )}
            </button>

            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() =>
                  user
                    ? setShowAccountMenu((open) => !open)
                    : openLogin()
                }
                aria-expanded={showAccountMenu}
                aria-label="Open account menu"
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-[#202820] hover:bg-[#F4F7F4] sm:px-3"
              >
                <User className="h-4 w-4 text-[#168447]" />
                <span className="hidden sm:inline">
                  {user?.name.split(" ")[0] || "Sign in"}
                </span>
                <ChevronDown className="hidden h-3.5 w-3.5 sm:block" />
              </button>
              {user && showAccountMenu && (
                <div className="kp-modal-enter absolute right-0 z-40 mt-2 w-44 rounded-xl border border-slate-200 bg-white p-1.5 text-[#202820] shadow-lg">
                  <button
                    type="button"
                    onClick={() => {
                      navigateToSection("account");
                      setShowAccountMenu(false);
                    }}
                    className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-[#F4F7F4]"
                  >
                    My Account
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await logout();
                      router.replace("/login");
                    }}
                    className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="border-b border-slate-100 bg-white px-3 py-2 md:hidden">
          <div className="mb-2 flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => setShowMapPicker(true)}
              className="flex min-w-0 flex-1 items-center gap-2 font-bold text-[#202820]"
            >
              <span className="min-w-0 flex-1 text-left leading-tight">
                <span className="flex items-center gap-1.5 text-xl font-black tracking-tight text-[#173b2b] sm:text-2xl">
                  <Clock className="h-5 w-5 shrink-0 text-amber-500" />
                  {deliveryEtaLabel}
                </span>
                <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[10px] font-medium text-slate-600">
                  <MapPin className="h-3 w-3 shrink-0 text-[#168447]" />
                  <span className="truncate">
                  {deliveryAddress ||
                    (customerLocation
                      ? "Delivery location selected"
                      : "Choose delivery location")}
                  </span>
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={handleDetectLiveLocation}
              className="shrink-0 font-bold text-[#168447]"
            >
              {detectingLocation ? "Locating…" : "Detect GPS"}
            </button>
          </div>
        </div>
      </header>

      {section === "orders" && (
        <header
          className={`sticky top-0 z-30 border-b px-4 py-4 shadow-sm ${
            selectedOrder
              ? "border-[#14532d] bg-[#173b2b] text-white"
              : "border-slate-100 bg-white"
          }`}
        >
          <div className="mx-auto flex max-w-4xl items-center gap-3">
            <button
              type="button"
              onClick={() =>
                selectedOrder
                  ? setSelectedOrderId(null)
                  : setSection("home")
              }
              aria-label={selectedOrder ? "Back to order history" : "Back to shop"}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border ${
                selectedOrder
                  ? "border-white/30 text-white hover:bg-white/10"
                  : "border-slate-200 text-[#202820] hover:bg-slate-50"
              }`}
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            {selectedOrder ? (
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <h1 className="truncate text-base font-extrabold tracking-tight text-white">
                    Order #{selectedOrder.orderNumber}
                  </h1>
                  <button
                    type="button"
                    aria-label="Copy order number"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          selectedOrder.orderNumber
                        );
                        showToast("Order number copied.");
                      } catch {
                        setErrorMsg("Could not copy the order number.");
                      }
                    }}
                    className="shrink-0 rounded p-1 text-white/75 hover:bg-white/10"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>
                <p className="text-sm text-white/75">
                  {selectedOrder.items.length}{" "}
                  {selectedOrder.items.length === 1 ? "item" : "items"}
                </p>
              </div>
            ) : (
              <h1 className="flex-1 text-xl font-extrabold tracking-tight text-[#14181f]">
                Your Orders
              </h1>
            )}
            {selectedOrder && (
              <button
                type="button"
                onClick={() => {
                  setSelectedOrderId(null);
                  setAccountTab("support");
                  setSection("account");
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-2 text-sm font-bold ${
                  selectedOrder
                    ? "border-white/35 text-white hover:bg-white/10"
                    : "border-slate-200 text-pink-600 hover:bg-pink-50"
                }`}
              >
                <MessageCircle className="h-4 w-4" />
                Get Help
              </button>
            )}
          </div>
        </header>
      )}

      {/* Main Content Container */}
      <main
        key={section === "account" ? `${section}:${accountTab}` : section}
        className="kp-page-enter mx-auto w-full max-w-[1440px] px-3 py-4 sm:px-5"
      >
        {toastMessage && (
          <div
            role="status"
            aria-live="polite"
            className="fixed right-4 bottom-4 z-[100] flex max-w-sm items-center gap-3 rounded-xl border border-amber-200 bg-white px-4 py-3 text-sm font-semibold text-[#202820] shadow-xl"
          >
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
            <span>{toastMessage}</span>
            <button
              type="button"
              onClick={() => setToastMessage("")}
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {message && (
          <div className="mb-4 flex items-center justify-between rounded-[12px] border border-[#168447]/30 bg-white px-4 py-2.5 text-xs font-semibold text-[#168447]">
            <span>{message}</span>
            <button type="button" onClick={() => setMessage("")}>
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {errorMsg && (
          <div className="mb-4 flex items-center justify-between rounded-[12px] border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg("")}>
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {(section === "home" ||
          section === "categories" ||
          section === "search" ||
          section === "offers") && (
          <div className="space-y-6">
            {/* Full-Width Product Experience (2-col mobile, 3-col tablet, 4-5 col desktop) */}
            <div className="space-y-6">
              {loading ? (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                    <div
                      key={i}
                      className="h-56 animate-pulse rounded-[12px] border border-slate-200 bg-white p-3"
                    >
                      <div className="h-24 rounded-[10px] bg-[#F4F7F4]" />
                      <div className="mt-3 h-3 w-3/4 rounded bg-slate-200" />
                      <div className="mt-2 h-3 w-1/2 rounded bg-slate-200" />
                    </div>
                  ))}
                </div>
              ) : section === "home" ? (
                <>
                  <section
                    ref={heroRef}
                    className={`kp-grocery-hero relative isolate min-h-[220px] overflow-hidden rounded-[20px] bg-[#e7edd8] shadow-sm sm:min-h-[235px] ${
                      heroInView ? "is-in-view" : ""
                    }`}
                  >
                    <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_68%_45%,rgba(255,255,255,0.82),transparent_58%),linear-gradient(105deg,#edf2e8_0%,#e0e9d7_55%,#c5d8b7_100%)]" />
                    <div className="relative flex min-h-[220px] items-center px-5 py-6 sm:min-h-[235px] sm:px-8 lg:px-12">
                      <div className="z-10 max-w-xl">
                        <span className="inline-block rounded-full bg-[#d8a845] px-3 py-1 text-[10px] font-extrabold uppercase tracking-wide text-[#263b20]">
                          Good Quality · Best Prices · Fast Delivery
                        </span>
                        <h1 className="mt-3 max-w-lg font-display text-3xl font-bold leading-[1.05] tracking-tight text-[#173b2b] sm:text-4xl lg:text-5xl">
                          Fresh Groceries at Your Doorstep
                        </h1>
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setSection("categories")}
                            className="kp-action inline-flex items-center gap-2 rounded-full bg-[#168447] px-5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-[#126b39]"
                          >
                            Shop Now <ChevronRight className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowMapPicker(true)}
                            className="kp-action rounded-full border border-[#168447]/30 bg-white/70 px-4 py-2.5 text-xs font-bold text-[#14532d] hover:bg-white"
                          >
                            {customerLocation ? "Change delivery location" : "Set delivery location"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAccountTab("subscriptions");
                              navigateToSection("account");
                            }}
                            className="kp-action rounded-full px-3 py-2.5 text-xs font-bold text-[#14532d] hover:bg-white/50"
                          >
                            Subscriptions
                          </button>
                        </div>
                      </div>

                      <div
                        aria-hidden="true"
                        className="kp-hero-scene pointer-events-none absolute inset-y-0 right-0 hidden w-[42%] lg:block"
                      >
                        <div className="absolute top-[15%] left-[28%] h-52 w-52 rounded-full bg-white/55 blur-2xl" />
                        <div className="kp-hero-basket">
                          <div className="kp-hero-basket-handle" />
                          <div className="kp-hero-basket-fruits">
                            <img src="/images/products/tomatoes.jpg" alt="" loading="lazy" />
                            <img src="/images/products/bananas.jpg" alt="" loading="lazy" />
                            <img src="/images/products/milk.jpg" alt="" loading="lazy" />
                          </div>
                          <div className="kp-hero-basket-body" />
                        </div>
                        <div className="kp-hero-orbit kp-hero-orbit--tomato">
                          <img src="/images/products/tomatoes.jpg" alt="" loading="lazy" />
                        </div>
                        <div className="kp-hero-orbit kp-hero-orbit--banana">
                          <img src="/images/products/bananas.jpg" alt="" loading="lazy" />
                        </div>
                        <div className="kp-hero-delivery">
                          <Bike className="h-4 w-4 text-[#168447]" />
                          Fast local delivery
                        </div>
                      </div>
                    </div>
                  </section>

                  {(storefrontMarketing?.storefrontPosters?.length ?? 0) > 0 && (
                    <section
                      aria-label="Store posters"
                      className="flex snap-x gap-3 overflow-x-auto pb-1"
                    >
                      {storefrontMarketing?.storefrontPosters
                        ?.filter((poster) => poster.isActive)
                        .map((poster) => (
                          <article
                            key={poster.id}
                            className="relative h-40 min-w-[min(88vw,560px)] snap-start overflow-hidden rounded-2xl bg-emerald-950 sm:h-48 sm:min-w-[520px]"
                          >
                            <img
                              src={poster.imageUrl}
                              alt={poster.title}
                              loading="lazy"
                              className="absolute inset-0 h-full w-full object-cover"
                            />
                            <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/25 to-transparent" />
                            <div className="relative flex h-full max-w-[75%] flex-col justify-end p-4 text-white sm:p-6">
                              <h2 className="text-xl font-extrabold sm:text-2xl">
                                {poster.title}
                              </h2>
                              {poster.subtitle && (
                                <p className="mt-1 text-xs font-medium text-white/90 sm:text-sm">
                                  {poster.subtitle}
                                </p>
                              )}
                            </div>
                          </article>
                        ))}
                    </section>
                  )}

                  {(storefrontMarketing?.storefrontOffers?.length ?? 0) > 0 && (
                    <section className="space-y-3">
                      <div className="flex items-center gap-2">
                        <Tag className="h-4 w-4 text-[#168447]" />
                        <h2 className="text-base font-extrabold text-[#202820]">
                          Offers from {storefrontMarketing?.name || "your store"}
                        </h2>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {storefrontMarketing?.storefrontOffers
                          ?.filter((offer) => offer.isActive)
                          .map((offer) => (
                            <article
                              key={offer.id}
                              className="flex min-h-32 flex-col justify-between rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm"
                            >
                              <div>
                                <h3 className="text-sm font-extrabold text-emerald-950">
                                  {offer.title}
                                </h3>
                                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                                  {offer.description}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (offer.couponCode) {
                                    setCartStep(1);
                                    setSection("cart");
                                    applyCouponCode(offer.couponCode);
                                  } else {
                                    setSection("categories");
                                  }
                                }}
                                className="mt-3 self-start rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800"
                              >
                                {offer.couponCode
                                  ? `Use ${offer.couponCode}`
                                  : "Shop offer"}
                              </button>
                            </article>
                          ))}
                      </div>
                    </section>
                  )}

                  {/* Shop by Category */}
                  <MotionReveal className="space-y-3">
                  <section>
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-base font-extrabold text-[#202820]">
                        Shop by Category
                      </h2>
                      <button
                        type="button"
                        onClick={() => setSection("categories")}
                        className="text-xs font-bold text-[#168447] hover:underline"
                      >
                        View all →
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                      {categories.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedCategory(c.id);
                            setSection("categories");
                          }}
                          className="kp-motion-card kp-action flex min-h-[78px] items-center gap-3 rounded-[14px] border border-slate-200 bg-white p-2.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#168447] hover:shadow-md sm:p-3"
                        >
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#F4F7F4] p-1 sm:h-14 sm:w-14">
                            <img
                              src={getCategoryImageUrl(c.name)}
                              alt={c.name}
                              className="h-full w-full object-contain"
                            />
                          </div>
                          <span className="line-clamp-2 text-[11px] font-bold leading-tight text-[#202820] sm:text-xs">
                            {c.name}
                          </span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setSection("categories")}
                        className="kp-motion-card kp-action flex min-h-[78px] items-center justify-center gap-2 rounded-[14px] border border-slate-200 bg-white p-3 text-xs font-bold text-[#168447] shadow-sm transition hover:-translate-y-0.5 hover:border-[#168447] hover:shadow-md"
                      >
                        <LayoutGrid className="h-5 w-5" />
                        More Categories
                      </button>
                    </div>
                  </section>
                  </MotionReveal>

                  {/* Today's Offers */}
                  <MotionReveal>
                  <section className="kp-motion-card rounded-[18px] border border-[#d4efc7] bg-[#edf8e8] p-3 sm:p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Tag className="h-4 w-4 text-[#168447]" />
                        <h2 className="text-base font-extrabold text-[#14532d]">
                          Today&apos;s Offers
                        </h2>
                        <span className="rounded-full bg-[#168447] px-2.5 py-1 text-[10px] font-bold text-white">
                          SAVE MORE
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setOnlyOffers(true);
                          setSection("categories");
                        }}
                        className="text-xs font-bold text-[#168447] hover:underline"
                      >
                        View all offers →
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                      {todaysOffers.map((p) => (
                        <ShopProductCard
                          key={p.id}
                          product={p}
                          qtyInCart={cart[p.id] ?? 0}
                          isWishlisted={wishlistIds.includes(p.id)}
                          onAdd={() => addOne(p)}
                          onDec={() => decOne(p.id)}
                          onInc={() => addOne(p)}
                          onToggleWishlist={() =>
                            mutateAccount({ action: "toggle_wishlist", productId: p.id })
                          }
                          onOpenDetails={() => setDetailProduct(p)}
                        />
                      ))}
                    </div>
                  </section>
                  </MotionReveal>

                  {/* Recently Purchased */}
                  {recentlyPurchased.length > 0 && (
                    <section>
                      <h2 className="mb-3 text-base font-extrabold text-[#202820]">
                        Recently Purchased
                      </h2>
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                        {recentlyPurchased.map((p) => (
                          <ShopProductCard
                            key={p.id}
                            product={p}
                            qtyInCart={cart[p.id] ?? 0}
                            isWishlisted={wishlistIds.includes(p.id)}
                            onAdd={() => addOne(p)}
                            onDec={() => decOne(p.id)}
                            onInc={() => addOne(p)}
                            onToggleWishlist={() =>
                              mutateAccount({
                                action: "toggle_wishlist",
                                productId: p.id,
                              })
                            }
                            onOpenDetails={() => setDetailProduct(p)}
                          />
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Best Sellers & Recommended */}
                  <section>
                    <h2 className="mb-3 text-base font-extrabold text-[#202820]">
                      Popular &amp; Recommended Products
                    </h2>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                      {products.slice(0, 8).map((p) => (
                        <ShopProductCard
                          key={p.id}
                          product={p}
                          qtyInCart={cart[p.id] ?? 0}
                          isWishlisted={wishlistIds.includes(p.id)}
                          onAdd={() => addOne(p)}
                          onDec={() => decOne(p.id)}
                          onInc={() => addOne(p)}
                          onToggleWishlist={() =>
                            mutateAccount({ action: "toggle_wishlist", productId: p.id })
                          }
                          onOpenDetails={() => setDetailProduct(p)}
                        />
                      ))}
                    </div>
                  </section>

                  {/* Monthly Grocery Essentials */}
                  {monthlyEssentials.length > 0 && (
                    <section>
                      <h2 className="mb-3 text-base font-extrabold text-[#202820]">
                        Monthly Grocery Essentials
                      </h2>
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                        {monthlyEssentials.map((p) => (
                          <ShopProductCard
                            key={p.id}
                            product={p}
                            qtyInCart={cart[p.id] ?? 0}
                            isWishlisted={wishlistIds.includes(p.id)}
                            onAdd={() => addOne(p)}
                            onDec={() => decOne(p.id)}
                            onInc={() => addOne(p)}
                            onToggleWishlist={() =>
                              mutateAccount({
                                action: "toggle_wishlist",
                                productId: p.id,
                              })
                            }
                            onOpenDetails={() => setDetailProduct(p)}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                </>
              ) : section === "offers" ? (
                <div className="space-y-5">
                  <section className="rounded-2xl bg-[#e8f4e5] p-5 sm:p-7">
                    <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-[11px] font-bold uppercase text-[#168447]">
                      <Tag className="h-3.5 w-3.5" /> Store deals
                    </span>
                    <h1 className="mt-3 text-2xl font-extrabold text-[#173b2b] sm:text-3xl">
                      Offers at {storefrontMarketing?.name || "your local store"}
                    </h1>
                    <p className="mt-1 text-sm text-[#173b2b]/75">
                      Live discounts and coupon rules configured by the store.
                    </p>
                  </section>

                  {(storefrontMarketing?.storefrontOffers?.length ?? 0) > 0 && (
                    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {storefrontMarketing?.storefrontOffers
                        ?.filter((offer) => offer.isActive)
                        .map((offer) => {
                          const coupon = storefrontCoupons.find(
                            (item) => item.code === offer.couponCode
                          );
                          return (
                            <article
                              key={offer.id}
                              className="flex flex-col justify-between rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm"
                            >
                              <div>
                                <h2 className="text-base font-extrabold text-[#173b2b]">
                                  {offer.title}
                                </h2>
                                <p className="mt-1 text-sm text-slate-600">
                                  {offer.description}
                                </p>
                                {coupon && (
                                  <p className="mt-2 text-xs font-medium text-slate-500">
                                    {coupon.discountType === "fixed"
                                      ? `${formatINR(coupon.discountValue)} off`
                                      : `${coupon.discountValue}% off`}
                                    {coupon.minOrderAmountPaise > 0
                                      ? ` · Min. order ${formatINR(coupon.minOrderAmountPaise)}`
                                      : ""}
                                    {coupon.maxDiscountPaise
                                      ? ` · Up to ${formatINR(coupon.maxDiscountPaise)}`
                                      : ""}
                                  </p>
                                )}
                              </div>
                              {coupon && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCouponInput(coupon.code);
                                    setMessage(
                                      `${coupon.code} is ready. Add eligible items and apply it in your cart.`
                                    );
                                    setOnlyOffers(false);
                                    setSection("categories");
                                  }}
                                  className="mt-4 self-start rounded-lg border border-dashed border-emerald-500 px-3 py-2 font-mono text-xs font-bold text-emerald-800 hover:bg-emerald-50"
                                >
                                  Apply {coupon.code}
                                </button>
                              )}
                            </article>
                          );
                        })}
                    </section>
                  )}

                  {storefrontCoupons.length > 0 && (
                    <section className="space-y-3">
                      <h2 className="text-lg font-extrabold text-[#202820]">
                        Available coupons
                      </h2>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {storefrontCoupons.map((coupon) => (
                          <article
                            key={coupon.id}
                            className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-[#168447]/50 bg-white p-4"
                          >
                            <div>
                              <div className="font-mono text-sm font-extrabold text-[#168447]">
                                {coupon.code}
                              </div>
                              <p className="mt-1 text-xs text-slate-600">
                                {coupon.title}
                              </p>
                              {coupon.minOrderAmountPaise > 0 && (
                                <p className="mt-1 text-[11px] text-slate-500">
                                  Minimum order{" "}
                                  {formatINR(coupon.minOrderAmountPaise)}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setCouponInput(coupon.code);
                                setMessage(
                                  `${coupon.code} is ready. Add eligible items and apply it in your cart.`
                                );
                                setOnlyOffers(false);
                                setSection("categories");
                              }}
                              className="shrink-0 rounded-lg bg-[#168447] px-3 py-2 text-xs font-bold text-white hover:bg-[#126b39]"
                            >
                              Apply
                            </button>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}

                  <section className="space-y-3">
                    <h2 className="text-lg font-extrabold text-[#202820]">
                      Discounted products
                    </h2>
                    {filteredProducts.length === 0 ? (
                      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                        There are no in-stock discounted products right now.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                        {filteredProducts.map((product) => (
                          <ShopProductCard
                            key={product.id}
                            product={product}
                            qtyInCart={cart[product.id] ?? 0}
                            isWishlisted={wishlistIds.includes(product.id)}
                            onAdd={() => addOne(product)}
                            onDec={() => decOne(product.id)}
                            onInc={() => addOne(product)}
                            onToggleWishlist={() =>
                              mutateAccount({
                                action: "toggle_wishlist",
                                productId: product.id,
                              })
                            }
                            onOpenDetails={() => setDetailProduct(product)}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              ) : (
                /* Categories & Search Filtered View */
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setOnlyInStock((v) => !v)}
                        className={`rounded-full border px-3 py-1 text-xs font-bold ${
                          onlyInStock
                            ? "border-[#168447] bg-[#168447] text-white"
                            : "border-slate-200 text-[#202820]"
                        }`}
                      >
                        In Stock Only
                      </button>
                      <button
                        type="button"
                        onClick={() => setOnlyOffers((v) => !v)}
                        className={`rounded-full border px-3 py-1 text-xs font-bold ${
                          onlyOffers
                            ? "border-[#F59E0B] bg-[#F59E0B] text-[#202820]"
                            : "border-slate-200 text-[#202820]"
                        }`}
                      >
                        Deals Only
                      </button>
                    </div>

                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                      className="rounded-[10px] border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <option value="default">Sort: Relevance</option>
                      <option value="price_asc">Price: Low to High</option>
                      <option value="discount_desc">Highest Discount</option>
                    </select>
                  </div>

                  {/* Mobile/Tablet Horizontal Category Strip */}
                  <div className="flex gap-2 overflow-x-auto pb-1 lg:hidden">
                    <button
                      type="button"
                      onClick={() => setSelectedCategory("")}
                      className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold ${
                        selectedCategory === ""
                          ? "bg-[#168447] text-white"
                          : "border border-slate-200 bg-white text-[#202820]"
                      }`}
                    >
                      All
                    </button>
                    {categories.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedCategory(c.id)}
                        className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold ${
                          selectedCategory === c.id
                            ? "bg-[#168447] text-white"
                            : "border border-slate-200 bg-white text-[#202820]"
                        }`}
                      >
                        {c.name}
                      </button>
                    ))}
                  </div>

                  {filteredProducts.length === 0 ? (
                    <div className="rounded-[14px] border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
                      No matching groceries found. Try clearing filters or searching another term.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                      {filteredProducts.map((p) => (
                        <ShopProductCard
                          key={p.id}
                          product={p}
                          qtyInCart={cart[p.id] ?? 0}
                          isWishlisted={wishlistIds.includes(p.id)}
                          onAdd={() => addOne(p)}
                          onDec={() => decOne(p.id)}
                          onInc={() => addOne(p)}
                          onToggleWishlist={() =>
                            mutateAccount({ action: "toggle_wishlist", productId: p.id })
                          }
                          onOpenDetails={() => setDetailProduct(p)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Dedicated Stepped Shopping Cart & Checkout */}
        {section === "cart" && renderCartSection()}

        {/* My Orders & Live Delivery Tracking */}
        {section === "orders" && (
          <div className="mx-auto max-w-3xl space-y-4">
            {selectedOrder ? (
              <div className="space-y-4 pb-24">
                <section className="space-y-5 bg-white px-4 py-5 sm:rounded-2xl sm:px-6">
                  <div className="flex items-center gap-3 border-b border-slate-200 pb-4">
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                      {selectedOrder.status === "delivered" ? (
                        <CheckCircle2 className="h-8 w-8" />
                      ) : (
                        <Package className="h-8 w-8" />
                      )}
                    </span>
                    <h2 className="text-2xl font-extrabold capitalize text-[#202020]">
                      {selectedOrder.status.replace(/_/g, " ")}
                    </h2>
                  </div>

                  {!["delivered", "cancelled", "rejected", "failed"].includes(
                    selectedOrder.status
                  ) && (
                    <LiveOrderTrackerCard
                      key={selectedOrder.id}
                      order={selectedOrder}
                      onArrivalNotified={() =>
                        showToast(
                          `Your delivery partner has arrived for order ${selectedOrder.orderNumber}.`
                        )
                      }
                      store={
                        orderStores.find(
                          (store) => store.id === selectedOrder.storeId
                        ) ??
                        branches.find(
                          (store) => store.id === selectedOrder.storeId
                        )
                      }
                    />
                  )}

                  <div className="space-y-5">
                    <h3 className="text-lg font-extrabold text-[#202020]">
                      {selectedOrder.items.length}{" "}
                      {selectedOrder.items.length === 1
                        ? "item in order"
                        : "items in order"}
                    </h3>
                    {selectedOrder.items.map((item) => {
                      const invoiceItem = invoicesByOrderId[
                        selectedOrder.id
                      ]?.items.find(
                        (candidate) => candidate.productId === item.productId
                      );
                      const originalUnitPrice =
                        invoiceItem?.mrpPaise ?? item.unitPricePaise;
                      const lineTotal =
                        invoiceItem?.lineTotalPaise ?? item.lineTotalPaise;
                      const imageUrl = getProductImageUrl({
                        id: item.productId,
                        name: item.productName,
                        imageUrl: products.find(
                          (product) => product.id === item.productId
                        )?.imageUrl,
                      });
                      return (
                        <div
                          key={item.productId}
                          className="flex items-center gap-3"
                        >
                          <img
                            src={imageUrl}
                            alt={item.productName}
                            loading="lazy"
                            className="h-[68px] w-[68px] shrink-0 rounded-xl object-cover"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 text-sm leading-snug text-[#202020]">
                              {item.productName}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                              {item.unit} · {item.quantity} unit
                              {item.quantity === 1 ? "" : "s"}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="text-sm font-extrabold text-[#202020]">
                              {formatINR(lineTotal)}
                            </p>
                            {originalUnitPrice * item.quantity > lineTotal && (
                              <p className="text-xs text-slate-400 line-through">
                                {formatINR(originalUnitPrice * item.quantity)}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-5 bg-white px-4 py-5 sm:rounded-2xl sm:px-6">
                  <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#202020]">
                    <FileText className="h-6 w-6" />
                    Bill Summary
                  </h2>
                  <div className="space-y-4 text-sm">
                    <div className="flex justify-between gap-4 text-slate-500">
                      <span>Item Total</span>
                      <span className="flex items-center gap-2 text-right">
                        {selectedOrder.items.some((item) => {
                          const invoiceItem = invoicesByOrderId[
                            selectedOrder.id
                          ]?.items.find(
                            (candidate) => candidate.productId === item.productId
                          );
                          return (
                            (invoiceItem?.mrpPaise ?? item.unitPricePaise) *
                              item.quantity >
                            item.lineTotalPaise
                          );
                        }) && (
                          <span className="text-slate-400 line-through">
                            {formatINR(
                              selectedOrder.items.reduce((total, item) => {
                                const invoiceItem = invoicesByOrderId[
                                  selectedOrder.id
                                ]?.items.find(
                                  (candidate) =>
                                    candidate.productId === item.productId
                                );
                                return (
                                  total +
                                  (invoiceItem?.mrpPaise ?? item.unitPricePaise) *
                                    item.quantity
                                );
                              }, 0)
                            )}
                          </span>
                        )}
                        <span className="font-semibold text-[#202020]">
                          {formatINR(selectedOrder.subtotalPaise)}
                        </span>
                      </span>
                    </div>
                    {(selectedOrder.discountPaise ?? 0) > 0 && (
                      <div className="flex justify-between gap-4 text-slate-500">
                        <span>
                          Discount
                          {selectedOrder.couponCode
                            ? ` (${selectedOrder.couponCode})`
                            : ""}
                        </span>
                        <span className="font-semibold text-emerald-700">
                          -{formatINR(selectedOrder.discountPaise ?? 0)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between gap-4 text-slate-500">
                      <span>Delivery Fee</span>
                      <span
                        className={
                          selectedOrder.deliveryChargePaise === 0
                            ? "font-bold text-emerald-700"
                            : "font-semibold text-[#202020]"
                        }
                      >
                        {selectedOrder.deliveryChargePaise === 0
                          ? "FREE"
                          : formatINR(selectedOrder.deliveryChargePaise)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-4 text-lg font-extrabold text-[#202020]">
                      <span>Total Bill</span>
                      <span>{formatINR(selectedOrder.grandTotalPaise)}</span>
                    </div>
                  </div>
                  {invoicesByOrderId[selectedOrder.id] && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpenInvoiceEmailForm(false);
                        setActiveInvoiceSale(invoicesByOrderId[selectedOrder.id]);
                      }}
                      className="ml-auto block rounded-xl bg-purple-100 px-5 py-3 text-center text-sm font-bold text-purple-700 hover:bg-purple-200"
                    >
                      Download Invoice / Credit Note
                    </button>
                  )}
                </section>

                {renderOrderRatingForm(selectedOrder)}

                <section className="space-y-5 bg-white px-4 py-5 sm:rounded-2xl sm:px-6">
                  <h2 className="text-xl font-extrabold text-[#202020]">
                    Order Details
                  </h2>
                  <dl className="space-y-4 text-sm">
                    <div>
                      <dt className="text-slate-500">Order ID</dt>
                      <dd className="flex items-center gap-2 text-[#202020]">
                        #{selectedOrder.orderNumber}
                        <button
                          type="button"
                          aria-label="Copy order ID"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                selectedOrder.orderNumber
                              );
                              showToast("Order number copied.");
                            } catch {
                              setErrorMsg("Could not copy the order number.");
                            }
                          }}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Receiver Details</dt>
                      <dd className="text-[#202020]">
                        {selectedOrder.customerName}
                        {selectedOrder.customerPhone
                          ? `, ${
                              selectedOrder.customerPhone.startsWith("+")
                                ? selectedOrder.customerPhone
                                : `+91 ${selectedOrder.customerPhone}`
                            }`
                          : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Delivery Address</dt>
                      <dd className="break-words text-[#202020]">
                        {selectedOrder.deliveryAddress}
                        {selectedOrder.deliveryZipcode
                          ? `, ${selectedOrder.deliveryZipcode}`
                          : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Order Placed at</dt>
                      <dd className="text-[#202020]">
                        {formatOrderPlacedAt(selectedOrder.createdAt).replace(
                          "Placed at ",
                          ""
                        )}
                      </dd>
                    </div>
                    {selectedOrder.status === "delivered" && (
                      <div>
                        <dt className="text-slate-500">Order Arrived at</dt>
                        <dd className="text-[#202020]">
                          {formatOrderPlacedAt(
                            selectedOrder.statusHistory.find(
                              (entry) => entry.status === "delivered"
                            )?.timestamp ?? selectedOrder.updatedAt
                          ).replace("Placed at ", "")}
                        </dd>
                      </div>
                    )}
                  </dl>
                </section>

                <button
                  type="button"
                  onClick={() => {
                    setAccountTab("support");
                    setSection("account");
                  }}
                  className="flex w-full items-center gap-4 rounded-2xl border border-slate-100 bg-white p-4 text-left shadow-sm"
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-pink-50 text-pink-600">
                    <MessageCircle className="h-6 w-6" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-extrabold text-[#202020]">
                      Need help with this order?
                    </span>
                    <span className="mt-0.5 block text-sm text-slate-500">
                      Find your issue or reach out via chat
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" />
                </button>
              </div>
            ) : (
              <>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "active", label: "Active" },
                  { id: "delivered", label: "Delivered" },
                  { id: "cancelled", label: "Cancelled" },
                ] as const
              ).map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setOrderFilter(filter.id)}
                  className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold ${
                    orderFilter === filter.id
                      ? "bg-[#168447] text-white"
                      : "border border-slate-200 bg-white text-slate-700"
                  }`}
                >
                  {filter.label}
                </button>
              ))}
            </div>
            {accountLoading ? (
              <div className="animate-pulse rounded-[14px] border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                Loading your orders…
              </div>
            ) : visibleOrders.length === 0 ? (
              <div className="rounded-[14px] border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
                {orders.length === 0
                  ? "You haven’t placed any orders yet."
                  : `There are no ${orderFilter} orders.`}
              </div>
            ) : (
              visibleOrders.map((ord, index) => (
                <Fragment key={ord.id}>
                <div
                  className="kp-motion-card overflow-hidden rounded-[22px] border border-slate-200/80 bg-white shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOrderId(ord.id);
                        setExpandedRatingOrderId(null);
                      }}
                      className="min-w-0 text-left"
                      aria-label={`View details for ${ord.orderNumber}`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-base font-extrabold text-[#20152c]">
                          {ord.status === "delivered"
                            ? "Order delivered"
                            : `Order ${ord.status.replace(/_/g, " ")}`}
                        </span>
                        {ord.status === "delivered" && (
                          <CheckCircle2 className="h-5 w-5 shrink-0 fill-emerald-500 text-white" />
                        )}
                      </div>
                      <div className="mt-1 text-sm text-slate-500">
                        {formatOrderPlacedAt(ord.createdAt)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {ord.orderNumber}
                        {ord.paymentCollected ? " · Paid" : ""}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-lg font-extrabold text-[#202820]">
                        {formatINR(ord.grandTotalPaise)}
                      </span>
                      <div className="relative">
                        <button
                          type="button"
                          aria-label={`More options for ${ord.orderNumber}`}
                          aria-expanded={openOrderMenuId === ord.id}
                          onClick={() =>
                            setOpenOrderMenuId((openId) =>
                              openId === ord.id ? null : ord.id
                            )
                          }
                          className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50"
                        >
                          <MoreVertical className="h-5 w-5" />
                        </button>
                        {openOrderMenuId === ord.id && (
                          <div className="absolute top-11 right-0 z-20 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenOrderMenuId(null);
                                setSelectedOrderId(ord.id);
                                setExpandedRatingOrderId(null);
                              }}
                              className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-slate-50"
                            >
                              View order details
                            </button>
                            {invoicesByOrderId[ord.id] && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenInvoiceEmailForm(false);
                                  setActiveInvoiceSale(invoicesByOrderId[ord.id]);
                                  setOpenOrderMenuId(null);
                                }}
                                className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-slate-50"
                              >
                                View invoice
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={emailingOrderId === ord.id}
                              onClick={() => {
                                setOpenOrderMenuId(null);
                                if (invoicesByOrderId[ord.id]) {
                                  setOpenInvoiceEmailForm(true);
                                  setActiveInvoiceSale(invoicesByOrderId[ord.id]);
                                } else {
                                  handleQuickEmailOrderInvoice(ord.id);
                                }
                              }}
                              className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
                            >
                              {emailingOrderId === ord.id
                                ? "Emailing invoice..."
                                : "Email invoice"}
                            </button>
                            {ord.status === "placed" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenOrderMenuId(null);
                                  handleCancelOrder(ord.id);
                                }}
                                className="w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50"
                              >
                                Cancel order
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-3 overflow-x-auto px-4 py-4 sm:px-5">
                    {ord.items.slice(0, 5).map((item) => {
                      const product = products.find(
                        (candidate) => candidate.id === item.productId
                      );
                      const imageUrl = getProductImageUrl({
                        id: item.productId,
                        name: item.productName,
                        imageUrl: product?.imageUrl,
                      });
                      return (
                        <div
                          key={item.productId}
                          title={`${item.productName} × ${item.quantity}`}
                          className="flex h-[76px] w-[76px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-100 bg-slate-50"
                        >
                          <img
                            src={imageUrl}
                            alt={item.productName}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        </div>
                      );
                    })}
                    {ord.items.length > 5 && (
                      <div className="flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-xl border border-slate-100 bg-slate-50 text-sm font-bold text-slate-600">
                        +{ord.items.length - 5}
                      </div>
                    )}
                  </div>

                  {!["delivered", "cancelled", "rejected", "failed"].includes(
                    ord.status
                  ) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOrderId(ord.id);
                        setExpandedRatingOrderId(null);
                      }}
                      className="flex w-full items-center justify-between border-y border-slate-100 px-5 py-3 text-left text-sm font-bold text-[#168447] hover:bg-[#f2f7f3]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <MapIcon className="h-4 w-4" />
                        Track your order
                      </span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  )}

                  <div className="grid grid-cols-2 border-t border-slate-100">
                    {ord.status === "delivered" ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrderId(ord.id);
                          setExpandedRatingOrderId(ord.id);
                        }}
                        className="min-h-16 border-r border-slate-100 px-3 text-center text-sm font-extrabold text-[#14181f] hover:bg-slate-50"
                      >
                        {ord.customerRating ? "Edit rating" : "Rate Order"}
                      </button>
                    ) : (
                      <div className="flex items-center justify-center px-3 text-center text-xs font-semibold text-slate-500">
                        {ord.status.replace(/_/g, " ")}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => handleReorder(ord)}
                      className="min-h-16 px-3 text-center text-sm font-extrabold text-pink-600 hover:bg-pink-50"
                    >
                      Order Again
                    </button>
                  </div>

                  {renderOrderRatingForm(ord)}
                </div>
                {index === 0 && products.length > 0 && (
                  <section className="space-y-3 rounded-[22px] border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
                    <h2 className="text-xl font-bold text-[#202020]">
                      Featured for you
                    </h2>
                    <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
                      {products.slice(0, 6).map((product) => (
                        <div key={product.id} className="w-[220px] shrink-0">
                          <ShopProductCard
                            product={product}
                            qtyInCart={cart[product.id] ?? 0}
                            isWishlisted={wishlistIds.includes(product.id)}
                            onAdd={() => addOne(product)}
                            onDec={() => decOne(product.id)}
                            onInc={() => addOne(product)}
                            onToggleWishlist={() =>
                              mutateAccount({
                                action: "toggle_wishlist",
                                productId: product.id,
                              })
                            }
                            onOpenDetails={() => setDetailProduct(product)}
                          />
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                </Fragment>
              ))
            )}
              </>
            )}
          </div>
        )}

        {/* My Account (Addresses, Wishlist, Subscriptions, Payments, Support) */}
        {section === "account" && (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
            <aside className="space-y-3">
            <div className="kp-motion-card flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:px-5">
              <div className="flex min-w-0 items-center gap-4">
                <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[#e5f7e9] text-[#168447]">
                  <User className="h-9 w-9 fill-current" />
                </span>
                <div className="min-w-0">
                  <h1 className="truncate text-xl font-extrabold text-[#202820]">
                    {user?.name}
                  </h1>
                  <p className="truncate text-sm text-slate-600">
                    {user?.email} <span className="px-1">·</span> {user?.phone}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  router.replace("/login");
                }}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-4 py-2.5 text-sm font-bold text-[#202820] hover:bg-[#F4F7F4]"
              >
                <LogOut className="h-4 w-4" /> Sign Out
              </button>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
              {(
                [
                  { id: "profile", label: "My Profile", icon: User },
                  { id: "addresses", label: "Saved Addresses", icon: MapPin },
                  { id: "wishlist", label: `Wishlist (${wishlistIds.length})`, icon: Heart },
                  {
                    id: "subscriptions",
                    label: `Subscriptions (${subscriptions.length})`,
                    icon: Repeat,
                  },
                  { id: "rewards", label: "Rewards", icon: Gift },
                  { id: "payments", label: "Payment History", icon: CreditCard },
                  { id: "support", label: "Support", icon: Headphones },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAccountTab(t.id)}
                    className={`kp-action inline-flex w-full shrink-0 items-center justify-start gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
                      accountTab === t.id
                        ? "bg-[#168447] text-white"
                        : "border border-slate-200 bg-white text-[#202820]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {t.label}
                  </button>
                );
              })}
            </div>
            </aside>
            <div className="min-w-0 space-y-4">

            {accountTab === "profile" && (
              <form
                onSubmit={async (event) => {
                  event.preventDefault();
                  const saved = await mutateAccount({
                    action: "update_profile",
                    name: profileName,
                  });
                  if (saved) {
                    await refreshSession();
                    setMessage("Your profile name was updated.");
                  }
                }}
                className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
              >
                <div>
                  <h2 className="text-base font-extrabold text-[#202820]">
                    Profile details
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Your verified email and mobile number are used to protect your account.
                  </p>
                </div>
                <label className="block text-xs font-semibold text-slate-700">
                  Full name
                  <input
                    required
                    minLength={2}
                    maxLength={80}
                    value={profileName}
                    onChange={(event) => setProfileName(event.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-normal text-[#202820]"
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Email
                    <input
                      value={user?.email ?? ""}
                      readOnly
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-600"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Mobile number
                    <input
                      value={user?.phone ?? ""}
                      readOnly
                      className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-600"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#168447] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#126b39]"
                >
                  <Save className="h-4 w-4" /> Save profile
                </button>
              </form>
            )}

            {accountTab === "addresses" && (
              <div className="space-y-5">
                <MotionReveal className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  {savedAddresses.map((addr) => (
                    <div
                      key={addr.id}
                      className="kp-motion-card flex min-h-[168px] items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
                    >
                      <span className="hidden h-24 w-24 shrink-0 items-center justify-center rounded-2xl bg-[#eff9ed] text-[#168447] sm:flex">
                        {addr.label === "Home" ? (
                          <Home className="h-12 w-12" />
                        ) : addr.label === "Work" ? (
                          <Building2 className="h-12 w-12" />
                        ) : (
                          <MapPin className="h-12 w-12" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#168447] px-3 py-1 text-xs font-bold text-white">
                            {addr.label === "Home" ? (
                              <Home className="h-3.5 w-3.5" />
                            ) : addr.label === "Work" ? (
                              <Building2 className="h-3.5 w-3.5" />
                            ) : (
                              <MapPin className="h-3.5 w-3.5" />
                            )}
                            {addr.label}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAddressId(addr.id);
                                setNewAddrLabel(addr.label);
                                setNewAddrText(addr.address);
                                setNewAddrZip(addr.zipcode ?? "");
                                setNewAddrLocation(
                                  addr.latitude !== undefined && addr.longitude !== undefined
                                    ? { latitude: addr.latitude, longitude: addr.longitude }
                                    : null
                                );
                              }}
                              aria-label={`Edit ${addr.label} address`}
                              className="kp-action rounded-full bg-[#eff9ed] p-2 text-[#168447] hover:bg-[#dff2dc]"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                mutateAccount({
                                  action: "remove_address",
                                  addressId: addr.id,
                                })
                              }
                              aria-label={`Remove ${addr.label} address`}
                              className="kp-action rounded-full bg-rose-50 p-2 text-rose-600 hover:bg-rose-100"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-2 line-clamp-2 text-sm font-medium leading-6 text-[#202820]">
                          <MapPin className="mr-1 inline h-4 w-4 text-[#168447]" />
                          {addr.address}
                        </p>
                        {addr.zipcode && (
                          <p className="mt-0.5 font-mono text-xs text-slate-500">
                            Postal code: {addr.zipcode}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setDeliveryAddress(addr.address);
                            setDeliveryZipcode(addr.zipcode);
                            setCustomerLocation(
                              addr.latitude !== undefined && addr.longitude !== undefined
                                ? {
                                    latitude: addr.latitude,
                                    longitude: addr.longitude,
                                  }
                                : null
                            );
                            setSection("home");
                            setMessage(`Delivering to ${addr.label}.`);
                          }}
                          className="kp-action mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#168447] py-2 text-sm font-bold text-[#168447] hover:bg-[#eff9ed]"
                        >
                          <Truck className="h-4 w-4" />
                          Deliver Here
                        </button>
                      </div>
                    </div>
                  ))}
                  {savedAddresses.length === 0 && (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600 xl:col-span-2">
                      No saved addresses yet. Add one below, or select its exact location on the map.
                    </div>
                  )}
                </MotionReveal>

                <MotionReveal>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ok = await mutateAccount({
                      action: editingAddressId ? "update_address" : "add_address",
                      ...(editingAddressId ? { addressId: editingAddressId } : {}),
                      label: newAddrLabel,
                      address: newAddrText,
                      zipcode: newAddrZip,
                      latitude: newAddrLocation?.latitude,
                      longitude: newAddrLocation?.longitude,
                    });
                    if (ok) {
                      setNewAddrText("");
                      setNewAddrZip("");
                      setNewAddrLocation(null);
                      setEditingAddressId(null);
                      setMessage(editingAddressId ? "Address updated." : "Saved new delivery address.");
                    }
                  }}
                  className="kp-motion-card space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
                >
                  <h2 className="flex items-center gap-2 text-base font-extrabold text-[#202820]">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#168447] text-white">
                      {editingAddressId ? <Pencil className="h-4 w-4" /> : <Plus className="h-5 w-5" />}
                    </span>
                      {editingAddressId ? "Edit Address" : "Add New Address"}
                  </h2>
                  <p className="text-xs text-slate-600">
                    Delivery coverage is checked by map distance from your store; postal code is optional.
                  </p>
                  <div className="grid grid-cols-1 items-end gap-3 lg:grid-cols-[180px_minmax(0,1fr)_auto]">
                    <label className="block text-xs font-semibold text-slate-700">
                      Address Type
                      <select
                        value={newAddrLabel}
                        onChange={(e) =>
                          setNewAddrLabel(e.target.value as "Home" | "Work" | "Other")
                        }
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm font-medium text-[#202820] outline-none focus:border-[#168447]"
                      >
                        <option value="Home">Home</option>
                        <option value="Work">Work</option>
                        <option value="Other">Other</option>
                      </select>
                    </label>
                    <label className="block text-xs font-semibold text-slate-700">
                      Address (Flat, street, landmark)
                      <span className="mt-1.5 flex gap-2">
                        <input
                          required
                          minLength={5}
                          maxLength={240}
                          value={newAddrText}
                          onChange={(e) => {
                            setNewAddrText(e.target.value);
                            setNewAddrLocation(null);
                          }}
                          placeholder="Enter your address..."
                          className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-3 text-sm font-normal text-[#202820] outline-none focus:border-[#168447]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAddressMapPicker(true)}
                          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#168447] px-3 py-2 text-xs font-bold text-[#168447] hover:bg-[#eff9ed]"
                          aria-label="Select address on map"
                        >
                          <MapPin className="h-4 w-4" />
                          <span className="hidden sm:inline">Map</span>
                        </button>
                      </span>
                    </label>
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#168447] px-5 py-3 text-sm font-bold text-white hover:bg-[#126b39]"
                    >
                      <Save className="h-4 w-4" />
                      {editingAddressId ? "Update Address" : "Save Address"}
                    </button>
                    {editingAddressId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAddressId(null);
                          setNewAddrText("");
                          setNewAddrZip("");
                          setNewAddrLocation(null);
                        }}
                        className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
                </MotionReveal>

                <div className="flex items-center gap-3 rounded-2xl bg-[#eff9ed] px-4 py-3 text-sm font-medium text-[#202820]">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#d7f0d7] text-[#168447]">
                    <ShieldCheck className="h-6 w-6" />
                  </span>
                  Your addresses are secure and only used for delivery purposes.
                </div>
              </div>
            )}

            {accountTab === "wishlist" && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {products
                  .filter((p) => wishlistIds.includes(p.id))
                  .map((p) => (
                    <ShopProductCard
                      key={p.id}
                      product={p}
                      qtyInCart={cart[p.id] ?? 0}
                      isWishlisted={true}
                      onAdd={() => addOne(p)}
                      onDec={() => decOne(p.id)}
                      onInc={() => addOne(p)}
                      onToggleWishlist={() =>
                        mutateAccount({ action: "toggle_wishlist", productId: p.id })
                      }
                      onOpenDetails={() => setDetailProduct(p)}
                    />
                  ))}
                {wishlistIds.length === 0 && (
                  <div className="col-span-full rounded-[14px] border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
                    Your wishlist is empty. Tap the heart icon on any item to save it.
                  </div>
                )}
              </div>
            )}

            {accountTab === "subscriptions" && (
              <div className="space-y-3 rounded-[14px] border border-slate-200 bg-white p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-extrabold text-[#202820]">
                      Scheduled deliveries
                    </h2>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Manage existing plans or create a recurring delivery.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={products.length === 0}
                    onClick={() => setSubscriptionProduct(products[0] ?? null)}
                    className="rounded-[10px] bg-[#168447] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    Start a plan
                  </button>
                </div>
                {subscriptions.length === 0 ? (
                  <p className="py-6 text-center text-slate-500">
                    No active grocery subscriptions yet.
                  </p>
                ) : (
                  subscriptions.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-slate-200 bg-[#F4F7F4] p-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-[#202820]">
                            {sub.productName}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              sub.status === "active"
                                ? "bg-[#168447] text-white"
                                : "bg-amber-200 text-[#202820]"
                            }`}
                          >
                            {sub.status}
                          </span>
                        </div>
                        <div className="mt-1 text-[#202820]/70">
                          {sub.quantity} {sub.unit} · {sub.frequency.toUpperCase()} ·{" "}
                          {formatINR(sub.unitPricePaise * sub.quantity)} / delivery · Next planned:{" "}
                          <strong>{sub.nextDeliveryDate}</strong>
                        </div>
                        {sub.initialPaymentAmountPaise && (
                          <div className="mt-1 text-[10px] font-semibold text-[#168447]">
                            First delivery paid {formatINR(sub.initialPaymentAmountPaise)} ·{" "}
                            {sub.paymentProvider?.toUpperCase()}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            mutateAccount({
                              action: "update_subscription",
                              subscriptionId: sub.id,
                              mode: sub.status === "active" ? "pause" : "resume",
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-[8px] border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                        >
                          {sub.status === "active" ? (
                            <>
                              <Pause className="h-3 w-3" /> Pause
                            </>
                          ) : (
                            <>
                              <Play className="h-3 w-3 text-[#168447]" /> Resume
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            mutateAccount({
                              action: "update_subscription",
                              subscriptionId: sub.id,
                              mode: "skip_next",
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-[8px] border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                        >
                          <SkipForward className="h-3 w-3" /> Skip Next
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {accountTab === "payments" && (
              <div className="space-y-2 rounded-[14px] border border-slate-200 bg-white p-4 text-xs">
                {paymentHistory.map((ph) => (
                  <div
                    key={ph.orderId}
                    className="flex items-center justify-between rounded-[10px] bg-[#F4F7F4] px-3 py-2"
                  >
                    <div>
                      <div className="font-bold text-[#202820]">{ph.orderNumber}</div>
                      <div className="text-[11px] text-[#202820]/65">
                        {new Date(ph.createdAt).toLocaleString("en-IN")} ·{" "}
                        {ph.method.replace(/_/g, " ").toUpperCase()}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-extrabold text-[#202820]">
                        {formatINR(ph.amountPaise)}
                      </div>
                      <div className="text-[10px] font-bold uppercase text-[#168447]">
                        {ph.paid ? "Paid" : "Pending / COD"}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {accountTab === "rewards" && (
              <section className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl bg-[#173b2b] p-5 text-white">
                    <div className="flex items-center gap-2 text-sm font-bold">
                      <Gift className="h-4 w-4 text-amber-300" />
                      Reward points
                    </div>
                    <div className="mt-4 text-3xl font-extrabold">
                      {customerProfile?.loyaltyPoints ?? 0}
                    </div>
                    <p className="mt-1 text-xs text-white/75">
                      Points recorded on your customer account
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-5">
                    <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Recorded purchases
                    </div>
                    <div className="mt-4 text-2xl font-extrabold text-[#202820]">
                      {formatINR(customerProfile?.totalPurchasesPaise ?? 0)}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Total purchases recorded for this account
                    </p>
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
                  Wallet balance and point redemption are not enabled for this store yet.
                  No wallet credit or reward value is assumed here.
                </div>
              </section>
            )}

            {accountTab === "support" && (
              <div className="space-y-2 rounded-[14px] border border-slate-200 bg-white p-5 text-xs">
                <h2 className="text-sm font-extrabold text-[#202820]">
                  {business?.name || storefrontName || "Store"} Customer Support
                </h2>
                <p className="text-[#202820]/75">
                  Need help with an order, missing item, or subscription schedule? Reach our store desk directly.
                </p>
                <div className="flex flex-wrap gap-3 pt-2">
                  {(currentBranch?.phone || business?.phone) && (
                    <a
                      href={`tel:${currentBranch?.phone || business?.phone}`}
                      className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#168447] px-4 py-2 font-bold text-white"
                    >
                      Call Store ({currentBranch?.phone || business?.phone})
                    </a>
                  )}
                  <div className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#F4F7F4] px-3 py-2 font-semibold">
                    <Clock className="h-3.5 w-3.5 text-[#168447]" />
                    Delivery Hours: {currentBranch?.operatingHours || "Every day"}
                  </div>
                </div>
              </div>
            )}
            </div>
          </div>
        )}
      </main>

      <footer className="mx-auto mt-8 w-full max-w-[1440px] px-3 pb-24 sm:px-5 lg:pb-8">
        <div className="overflow-hidden rounded-3xl bg-[#163d2b] text-white shadow-lg">
          <div className="grid gap-8 px-6 py-8 sm:px-8 lg:grid-cols-[1.2fr_1fr_1fr] lg:px-10">
            <div>
              <div className="text-lg font-extrabold">
                {business?.name || storefrontName || "KiranaPro"}
              </div>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-emerald-50/75">
                Fresh essentials, careful delivery, and friendly local service.
              </p>
              <div className="mt-5 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-emerald-50">
                <ShieldCheck className="h-4 w-4" />
                Secure customer account
              </div>
            </div>
            <div className="space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-200">
                Store details
              </h2>
              <div className="flex items-start gap-2 text-sm text-white/85">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                <span>
                  {currentBranch?.address || business?.address || "Address not available"}
                  {business?.city ? `, ${business.city}` : ""}
                  {business?.state ? `, ${business.state}` : ""}
                  {business?.pincode ? ` ${business.pincode}` : ""}
                </span>
              </div>
              {(currentBranch?.phone || business?.phone) && (
                <a
                  href={`tel:${currentBranch?.phone || business?.phone}`}
                  className="flex items-center gap-2 text-sm text-white/85 transition hover:text-white"
                >
                  <PhoneCall className="h-4 w-4 text-emerald-300" />
                  {currentBranch?.phone || business?.phone}
                </a>
              )}
              {business?.email && (
                <a
                  href={`mailto:${business.email}`}
                  className="flex items-center gap-2 break-all text-sm text-white/85 transition hover:text-white"
                >
                  <Mail className="h-4 w-4 shrink-0 text-emerald-300" />
                  {business.email}
                </a>
              )}
            </div>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-200">
                Shop on the go
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-white/75">
                Install the customer app for a faster way to shop and track deliveries.
              </p>
              <button
                type="button"
                onClick={() => void handleInstallCustomerApp()}
                disabled={appInstalled}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-[#163d2b] shadow-sm transition hover:bg-emerald-50 disabled:cursor-default disabled:bg-emerald-100"
              >
                <Download className="h-4 w-4" />
                {appInstalled ? "App installed" : "Install customer app"}
              </button>
              <p className="mt-3 text-[11px] text-white/55">
                © {new Date().getFullYear()} {business?.name || storefrontName || "KiranaPro"}. All rights reserved.
              </p>
            </div>
          </div>
        </div>
      </footer>

      {installHelpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-customer-app-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-[#202820] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="install-customer-app-title" className="text-base font-extrabold">
                  Install the customer app
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Open your browser menu and choose <strong>Install app</strong> or{" "}
                  <strong>Add to Home Screen</strong>. On iPhone or iPad, use the Share
                  button, then choose <strong>Add to Home Screen</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInstallHelpOpen(false)}
                aria-label="Close install instructions"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setInstallHelpOpen(false)}
              className="mt-5 w-full rounded-xl bg-[#168447] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#126b39]"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {cartFeedback && (
        <div
          role="status"
          aria-live="polite"
          className="kp-modal-enter fixed top-24 right-4 left-4 z-40 mx-auto flex max-w-sm items-center gap-3 rounded-xl border border-teal-200 bg-white px-4 py-3 text-slate-800 shadow-lg sm:left-auto"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0 text-teal-700" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold">Added to your cart</div>
            <div className="truncate text-[11px] text-slate-600">{cartFeedback}</div>
          </div>
          <button
            type="button"
            onClick={() => setCartFeedback("")}
            aria-label="Dismiss add-to-cart confirmation"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Floating Cart Summary Bar */}
      {totalItemCount > 0 &&
        (section === "home" ||
          section === "categories" ||
          section === "search" ||
          section === "offers") && (
        <div className="fixed inset-x-3 bottom-16 z-30 lg:right-6 lg:bottom-5 lg:left-auto lg:w-96">
          <button
            type="button"
            onClick={() => {
              setCartStep(1);
              setSection("cart");
            }}
            className="kp-action flex w-full items-center justify-between rounded-[12px] bg-[#168447] px-4 py-3 text-white shadow-lg hover:bg-[#126b39]"
          >
            <div className="flex items-center gap-2.5 text-left">
              <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-[#F59E0B] text-xs font-extrabold text-[#202820]">
                {totalItemCount}
              </span>
              <div>
                <div className="text-xs font-extrabold">{formatINR(grandTotalPaise)}</div>
                <div className="text-[10px] text-white/85">
                  {mrpSavingsPaise > 0
                    ? `Saving ${formatINR(mrpSavingsPaise)} · Tap to checkout`
                    : "Tap to view cart & checkout"}
                </div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-extrabold">
              View Cart <ChevronRight className="h-4 w-4" />
            </span>
          </button>
        </div>
      )}

      {section === "orders" && selectedOrder && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-100 bg-white p-3 shadow-[0_-8px_24px_rgba(15,23,42,0.08)]">
          <div className="mx-auto grid max-w-3xl grid-cols-2 gap-3">
            <button
              type="button"
              disabled={selectedOrder.status !== "delivered"}
              onClick={() =>
                setExpandedRatingOrderId((openId) =>
                  openId === selectedOrder.id ? null : selectedOrder.id
                )
              }
              className="min-h-14 rounded-xl border-2 border-pink-500 px-3 text-base font-extrabold text-pink-600 hover:bg-pink-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {selectedOrder.customerRating ? "Edit Rating" : "Rate Order"}
            </button>
            <button
              type="button"
              onClick={() => handleReorder(selectedOrder)}
              className="min-h-14 rounded-xl bg-pink-600 px-3 text-base font-extrabold text-white hover:bg-pink-700"
            >
              Order Again
            </button>
          </div>
        </div>
      )}

      {/* Mobile Sticky Bottom Navigation: Home, Categories, Offers, Orders, Profile */}
      {section !== "orders" && (
        <nav
          aria-label="Mobile customer navigation"
          className="fixed inset-x-0 bottom-0 z-30 flex h-14 items-center justify-around border-t border-slate-200 bg-white lg:hidden"
        >
          {(
            [
              { id: "home", label: "Home", icon: Home },
              { id: "categories", label: "Categories", icon: LayoutGrid },
              { id: "offers", label: "Offers", icon: Tag },
              { id: "orders", label: "Orders", icon: Package },
              { id: "account", label: "Profile", icon: User },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateToSection(item.id)}
                className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-bold ${
                  active ? "text-[#168447]" : "text-slate-500"
                }`}
              >
                <Icon className="h-4.5 w-4.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {section === "orders" && !selectedOrder && totalItemCount > 0 && (
        <div className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-3xl items-center gap-3 rounded-2xl border border-slate-100 bg-white p-3 shadow-xl">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-extrabold text-[#14181f]">
              {netSubtotalPaise >= freeDeliveryAbovePaise
                ? "Free delivery unlocked"
                : `Shop for ${formatINR(
                    Math.max(0, freeDeliveryAbovePaise - netSubtotalPaise)
                  )} → Unlock free delivery`}
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-[#202020]"
                style={{
                  width: `${Math.min(
                    100,
                    (netSubtotalPaise / Math.max(1, freeDeliveryAbovePaise)) * 100
                  )}%`,
                }}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setCartStep(1);
              setSection("cart");
            }}
            className="flex shrink-0 items-center gap-2 rounded-xl bg-pink-600 px-4 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-pink-700"
          >
            <ShoppingCart className="h-5 w-5" />
            Cart
            <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-white px-1 text-xs text-pink-600">
              {totalItemCount}
            </span>
          </button>
        </div>
      )}

      {/* Product Details Modal */}
      {detailProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
          <div className="kp-modal-enter w-full max-w-md rounded-[14px] bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-bold uppercase text-[#168447]">
                  {detailProduct.brand} · {detailProduct.categoryName}
                </div>
                <h3 className="mt-0.5 text-base font-extrabold text-[#202820]">
                  {detailProduct.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailProduct(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-[#F4F7F4]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 flex h-48 items-center justify-center overflow-hidden rounded-[12px] bg-[#F4F7F4] p-3">
              <img
                src={getProductImageUrl(detailProduct)}
                alt={detailProduct.name}
                className="h-full w-full object-contain"
              />
            </div>

            <div className="mt-3 flex items-center justify-between text-xs">
              <div>
                <span className="text-lg font-extrabold text-[#202820]">
                  {formatINR(detailProduct.sellingPricePaise)}
                </span>{" "}
                {detailProduct.mrpPaise > detailProduct.sellingPricePaise && (
                  <span className="text-slate-400 line-through">
                    {formatINR(detailProduct.mrpPaise)}
                  </span>
                )}
                <div className="text-[11px] text-[#202820]/70">
                  Pack Unit: {detailProduct.unit} · GST {detailProduct.gstRatePercent}% ·{" "}
                  {detailProduct.stockQuantity > 0
                    ? `${detailProduct.stockQuantity} available`
                    : "Out of stock"}
                </div>
              </div>
              <button
                type="button"
                disabled={detailProduct.stockQuantity <= 0}
                onClick={() => {
                  addOne(detailProduct);
                  setDetailProduct(null);
                }}
                className="rounded-[10px] bg-[#168447] px-4 py-2 text-xs font-bold text-white disabled:bg-slate-200"
              >
                Add to Cart
              </button>
            </div>

          </div>
        </div>
      )}

      {subscriptionProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
          <div className="kp-modal-enter w-full max-w-md space-y-4 rounded-[14px] bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-[#202820]">
                  Start a scheduled delivery
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Pay for the first delivery now; future deliveries are scheduled.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSubscriptionProduct(null)}
                aria-label="Close subscription setup"
                className="rounded-lg p-1 text-slate-400 hover:bg-[#F4F7F4]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="block text-xs font-semibold text-slate-700">
              Product
              <select
                value={subscriptionProduct.id}
                onChange={(event) =>
                  setSubscriptionProduct(
                    products.find((product) => product.id === event.target.value) ??
                      null
                  )
                }
                className="mt-1.5 w-full rounded-[8px] border border-slate-300 bg-white px-3 py-2.5 text-sm"
              >
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} · {formatINR(product.sellingPricePaise)}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-semibold text-slate-700">
                Frequency
                <select
                  value={subFreq}
                  onChange={(event) =>
                    setSubFreq(
                      event.target.value as "daily" | "weekly" | "monthly"
                    )
                  }
                  className="mt-1.5 w-full rounded-[8px] border border-slate-300 bg-white px-2 py-2.5"
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Quantity
                <input
                  type="number"
                  min={1}
                  value={subQty}
                  onChange={(event) =>
                    setSubQty(Math.max(1, Number(event.target.value) || 1))
                  }
                  className="mt-1.5 w-full rounded-[8px] border border-slate-300 bg-white px-2 py-2.5"
                />
              </label>
            </div>
            <p className="text-xs text-slate-600">
              First delivery:{" "}
              <strong className="text-[#202820]">
                {formatINR(subscriptionProduct.sellingPricePaise * subQty)}
              </strong>
            </p>
            <button
              type="button"
              disabled={submitting || subscriptionProduct.stockQuantity < subQty}
              onClick={startSubscriptionCheckout}
              className="w-full rounded-[10px] bg-[#168447] py-2.5 text-sm font-bold text-white hover:bg-[#126b39] disabled:opacity-50"
            >
              {submitting
                ? "Starting checkout…"
                : `Pay & Start ${subFreq.toUpperCase()} Plan`}
            </button>
          </div>
        </div>
      )}

      {showMapPicker && (
        <MapLocationPickerModal
          initialLat={customerLocation?.latitude}
          initialLon={customerLocation?.longitude}
          initialAddress={deliveryAddress}
          initialZipcode={deliveryZipcode}
          branchName={currentBranch?.name || "Pavan Traders"}
          storeLatitude={currentBranch?.latitude}
          storeLongitude={currentBranch?.longitude}
          deliveryRadiusKm={currentBranch?.deliverySettings?.radiusKm}
          onConfirm={(sel) => {
            setCustomerLocation({ latitude: sel.latitude, longitude: sel.longitude });
            setDeliveryAddress(sel.address);
            setDeliveryZipcode(sel.zipcode);
            setLocationHint(
              `Map location set (${sel.latitude.toFixed(4)}, ${sel.longitude.toFixed(4)})`
            );
            setShowMapPicker(false);
          }}
          onClose={() => setShowMapPicker(false)}
        />
      )}

      {showAddressMapPicker && (
        <MapLocationPickerModal
          initialLat={newAddrLocation?.latitude}
          initialLon={newAddrLocation?.longitude}
          initialAddress={newAddrText}
          initialZipcode={newAddrZip}
          branchName={currentBranch?.name || "Pavan Traders"}
          storeLatitude={currentBranch?.latitude}
          storeLongitude={currentBranch?.longitude}
          deliveryRadiusKm={currentBranch?.deliverySettings?.radiusKm}
          onConfirm={(selection) => {
            setNewAddrText(selection.address);
            setNewAddrZip(selection.zipcode);
            setNewAddrLocation({
              latitude: selection.latitude,
              longitude: selection.longitude,
            });
            setShowAddressMapPicker(false);
          }}
          onClose={() => setShowAddressMapPicker(false)}
        />
      )}

      {paymentSession && (
        <OnlinePaymentModal
          session={paymentSession}
          onSuccess={(verified) =>
            paymentSession.purpose === "subscription"
              ? completeSubscription(verified)
              : submitConfirmedOrder(verified)
          }
          onClose={() => setPaymentSession(null)}
        />
      )}

      {activeInvoiceSale && business && (
        <ReceiptPreviewModal
          key={`${activeInvoiceSale.id}_${openInvoiceEmailForm ? "email" : "view"}`}
          sale={activeInvoiceSale}
          business={business}
          branch={
            orderStores.find((s) => s.id === activeInvoiceSale.storeId) ??
            branches.find((s) => s.id === activeInvoiceSale.storeId)
          }
          invoiceType="order"
          defaultEmail={invoiceEmail || user?.email || ""}
          initialShowEmailForm={openInvoiceEmailForm}
          onClose={() => {
            setActiveInvoiceSale(null);
            setOpenInvoiceEmailForm(false);
          }}
        />
      )}
    </div>
  );
}
