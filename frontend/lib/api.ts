import type {
  Cart,
  ChatResponse,
  DietType,
  GroupOrder,
  MenuResult,
  Order,
  OrderPreview,
  SearchRestaurantsResult,
  SuggestionsResponse,
  ToolTraceEntry,
  UserProfile,
} from "./types";

export const API_BASE =
  typeof window !== "undefined"
    ? process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
    : process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000";

const TOKEN_STORAGE_KEY = "twiggy_genie_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  tokenOverride?: string | null
): Promise<T> {
  const token = tokenOverride !== undefined ? tokenOverride : getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Network error";
    throw new ApiError(
      `Cannot reach Twiggy API at ${API_BASE} (${detail}). Ensure the FastAPI backend is running.`,
      0,
      "NETWORK_ERROR"
    );
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const err = await res.json();
      if (typeof err?.detail === "string") {
        msg = err.detail;
      } else if (err?.detail?.message) {
        msg = err.detail.message;
        code = err.detail.code;
      }
    } catch {
      // ignore json parse error
    }
    throw new ApiError(msg, res.status, code);
  }
  return res.json() as Promise<T>;
}

export async function signup(payload: {
  email: string;
  password: string;
  name: string;
  city: string;
  address?: string;
  lat?: number;
  lng?: number;
  diet: DietType;
  allergens: string[];
  budget: number;
}): Promise<{ token: string; user: UserProfile }> {
  return apiFetch("/api/auth/signup", { method: "POST", body: JSON.stringify(payload) }, null);
}

export async function login(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; user: UserProfile }> {
  return apiFetch("/api/auth/login", { method: "POST", body: JSON.stringify(payload) }, null);
}

export async function createEvalToken(payload: {
  diet: DietType;
  allergens: string[];
  city: string;
  budget: number;
  address?: string;
  lat?: number;
  lng?: number;
  name?: string;
}): Promise<{ token: string; user_id: string; profile: UserProfile }> {
  return apiFetch("/api/eval/token", { method: "POST", body: JSON.stringify(payload) }, null);
}

export async function resolveLocation(
  lat: number,
  lng: number
): Promise<{
  city: string;
  address: string;
  lat: number;
  lng: number;
  nearest_hub_distance_km: number;
  detected_place?: string | null;
  in_service_radius: boolean;
}> {
  return apiFetch(
    "/api/location/resolve",
    { method: "POST", body: JSON.stringify({ lat, lng }) },
    null
  );
}

export async function fetchMe(): Promise<UserProfile> {
  return apiFetch("/api/auth/me");
}

export async function updateProfile(payload: Partial<UserProfile>): Promise<UserProfile> {
  return apiFetch("/api/auth/me", { method: "PUT", body: JSON.stringify(payload) });
}

export async function searchRestaurants(params: {
  city?: string;
  cuisine?: string;
  query?: string;
  max_price?: number;
  max_eta_minutes?: number;
  open_only?: boolean;
  limit?: number;
}): Promise<SearchRestaurantsResult> {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== "" && v !== null) sp.set(k, String(v));
  });
  return apiFetch(`/api/restaurants?${sp.toString()}`);
}

export async function getMenu(restaurantId: string, safeOnly = false): Promise<MenuResult> {
  return apiFetch(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu?safe_only=${safeOnly}`);
}

export async function fetchCart(): Promise<Cart> {
  return apiFetch("/api/cart");
}

export async function addCartItem(dishId: string, quantity = 1): Promise<Cart> {
  return apiFetch("/api/cart/items", {
    method: "POST",
    body: JSON.stringify({ dish_id: dishId, quantity }),
  });
}

export async function updateCartItem(dishId: string, quantity: number): Promise<Cart> {
  return apiFetch(`/api/cart/items/${encodeURIComponent(dishId)}`, {
    method: "PATCH",
    body: JSON.stringify({ quantity }),
  });
}

export async function clearCart(): Promise<Cart> {
  return apiFetch("/api/cart", { method: "DELETE" });
}

export async function previewOrder(): Promise<OrderPreview> {
  return apiFetch("/api/orders/preview", { method: "POST" });
}

export async function placeOrder(
  confirmationId: string,
  confirmHighValue = false
): Promise<Order> {
  return apiFetch("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      confirmation_id: confirmationId,
      confirm_high_value: confirmHighValue,
    }),
  });
}

export async function fetchOrders(): Promise<Order[]> {
  return apiFetch("/api/orders");
}

export async function cancelOrder(orderId: string): Promise<{ cancelled: boolean; status: string; message: string }> {
  return apiFetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: "POST" });
}

export async function advanceOrderDemo(orderId: string): Promise<Order> {
  return apiFetch(`/api/orders/${encodeURIComponent(orderId)}/advance`, { method: "POST" });
}

export async function fetchSuggestions(
  localHour?: number,
  weatherCondition?: string
): Promise<SuggestionsResponse> {
  const sp = new URLSearchParams();
  if (localHour !== undefined) sp.set("local_hour", String(localHour));
  if (weatherCondition) sp.set("weather_condition", weatherCondition);
  return apiFetch(`/api/suggestions?${sp.toString()}`);
}

export async function createGroupOrder(title: string): Promise<GroupOrder> {
  return apiFetch("/api/group-orders", {
    method: "POST",
    body: JSON.stringify({ title }),
  });
}

export async function getGroupOrder(shareCode: string): Promise<GroupOrder> {
  return apiFetch(`/api/group-orders/${encodeURIComponent(shareCode)}`, {}, null);
}

export async function searchGroupDishes(
  shareCode: string,
  query = ""
): Promise<
  Array<{
    dish_id: string;
    dish_name: string;
    restaurant_id: string;
    restaurant_name: string;
    price: number;
    veg_type: string;
    spice_level: number;
    eta_minutes: number;
  }>
> {
  const sp = new URLSearchParams();
  if (query) sp.set("query", query);
  return apiFetch(
    `/api/group-orders/${encodeURIComponent(shareCode)}/dishes?${sp.toString()}`,
    {},
    null
  );
}

export async function joinGroupOrder(
  shareCode: string,
  name: string,
  diet = "veg",
  allergens: string[] = []
): Promise<{ participant_id: string; invite_token: string }> {
  return apiFetch(
    `/api/group-orders/${encodeURIComponent(shareCode)}/join`,
    {
      method: "POST",
      body: JSON.stringify({ name, diet, allergens }),
    },
    null
  );
}

export async function addGroupOrderItem(
  shareCode: string,
  participantName: string,
  dishId: string,
  quantity = 1,
  inviteToken?: string
): Promise<GroupOrder> {
  return apiFetch(
    `/api/group-orders/${encodeURIComponent(shareCode)}/items`,
    {
      method: "POST",
      body: JSON.stringify({
        participant_name: participantName,
        dish_id: dishId,
        quantity,
        invite_token: inviteToken,
      }),
    },
    null
  );
}

export async function previewGroupOrder(shareCode: string): Promise<OrderPreview> {
  return apiFetch(`/api/group-orders/${encodeURIComponent(shareCode)}/preview`, {
    method: "POST",
  });
}

export async function placeGroupOrder(
  shareCode: string,
  confirmationId: string,
  confirmHighValue = false
): Promise<Order> {
  return apiFetch(`/api/group-orders/${encodeURIComponent(shareCode)}/place`, {
    method: "POST",
    body: JSON.stringify({
      confirmation_id: confirmationId,
      confirm_high_value: confirmHighValue,
      title: "Group Order",
    }),
  });
}

export async function streamChat(
  payload: {
    message: string;
    session_id?: string | null;
    weather_condition?: string;
    local_hour?: number;
  },
  handlers: {
    onSession?: (sessionId: string) => void;
    onToolCall?: (entry: ToolTraceEntry) => void;
    onToken?: (delta: string) => void;
    onCartUpdate?: (cart: Cart) => void;
    onPreview?: (preview: OrderPreview) => void;
    onActiveOrder?: (order: Order) => void;
    onDone?: (res: ChatResponse) => void;
  }
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/api/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok || !res.body) {
    throw new ApiError(`Chat stream failed (${res.status})`, res.status);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (!dataLines.length) return;
    const raw = dataLines.join("\n");
    try {
      const parsed = JSON.parse(raw);
      if (eventName === "session") handlers.onSession?.(parsed.session_id);
      else if (eventName === "tool_call") handlers.onToolCall?.(parsed);
      else if (eventName === "token") handlers.onToken?.(parsed.delta);
      else if (eventName === "cart_update") handlers.onCartUpdate?.(parsed);
      else if (eventName === "preview") handlers.onPreview?.(parsed);
      else if (eventName === "active_order") handlers.onActiveOrder?.(parsed);
      else if (eventName === "done") handlers.onDone?.(parsed);
    } catch {
      // ignore malformed SSE chunk
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() || "";
    for (const part of parts) {
      if (part.trim()) processBlock(part);
    }
  }
  if (buffer.trim()) processBlock(buffer);
}

export function subscribeOrderEvents(
  token: string,
  onOrderEvent: (evt: {
    type: string;
    order_id: string;
    status: string;
    note: string;
    eta_minutes: number;
    timestamp: string;
  }) => void
): () => void {
  const controller = new AbortController();
  (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/orders/stream`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      if (!res.ok || !res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (!controller.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const blocks = buf.split(/\r?\n\r?\n/);
        buf = blocks.pop() || "";
        for (const block of blocks) {
          const lines = block.split(/\r?\n/);
          let ev = "";
          let data = "";
          for (const line of lines) {
            if (line.startsWith("event:")) ev = line.slice(6).trim();
            else if (line.startsWith("data:")) data = line.slice(5).trim();
          }
          if (ev === "order_status" && data) {
            try {
              onOrderEvent(JSON.parse(data));
            } catch {
              // ignore
            }
          }
        }
      }
    } catch {
      // aborted or disconnected
    }
  })();
  return () => controller.abort();
}

export async function getSafetyAudit(): Promise<Array<Record<string, unknown>>> {
  return apiFetch("/api/safety/audit");
}

export async function getMcpObservability(): Promise<Array<Record<string, unknown>>> {
  return apiFetch("/api/mcp/observability");
}

export async function getPersonalAnalytics(): Promise<Record<string, unknown>> {
  return apiFetch("/api/analytics/personal");
}

export async function getMapRestaurants(): Promise<Record<string, unknown>> {
  return apiFetch("/api/restaurants/map");
}

export async function compareDishes(query: string): Promise<Record<string, unknown>> {
  return apiFetch(`/api/dishes/compare?query=${encodeURIComponent(query)}`);
}

export async function optimizeBasket(numPeople: number, maxBudget: number): Promise<Record<string, unknown>> {
  return apiFetch("/api/commerce/optimize-basket", {
    method: "POST",
    body: JSON.stringify({ num_people: numPeople, max_budget: maxBudget }),
  });
}

export async function getGroupSafetyReport(shareCode: string): Promise<Record<string, unknown>> {
  return apiFetch(`/api/group-orders/${encodeURIComponent(shareCode)}/safety-report`);
}
