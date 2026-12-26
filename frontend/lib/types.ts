export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  budget: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes?: number;
  is_safe_for_user: boolean;
  blocked_reasons: string[];
  allergen_confidence?: string;
  allergen_warning?: string | null;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  injection_detected: boolean;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  travel_minutes: number;
  eta_minutes: number;
  matching_safe_dishes: Dish[];
}

export interface SearchRestaurantsResult {
  city: string;
  total_found: number;
  restaurants: RestaurantSummary[];
}

export interface MenuResult {
  restaurant: RestaurantSummary;
  total_dishes: number;
  dishes: Dish[];
}

export interface CartItem {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
  prep_minutes: number;
  eta_minutes: number;
}

export interface Cart {
  user_id: string;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  eta_minutes: number;
  budget: number;
  exceeds_budget: boolean;
  requires_high_value_confirm: boolean;
  cart_version?: number;
  warnings: string[];
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  eta_minutes: number;
  delivery_address: string;
  city: string;
  requires_high_value_confirm: boolean;
  high_value_threshold: number;
  cart_version?: number;
  risk_assessment?: {
    risk_score?: number;
    risk_level?: string;
    reasons?: string[];
  } | null;
  message: string;
}

export interface OrderEvent {
  status: string;
  note: string;
  created_at: string;
}

export interface Order {
  order_id: string;
  status: string;
  total_amount: number;
  eta_minutes: number;
  delivery_address: string;
  city: string;
  items: Array<{
    dish_id: string;
    dish_name: string;
    restaurant_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  events: OrderEvent[];
  created_at: string;
  updated_at: string;
}

export interface ToolTraceEntry {
  tool: string;
  arguments: Record<string, unknown>;
  result_summary: string;
  ok: boolean;
  duration_ms: number;
}

export interface DecisionTraceEntry {
  stage: string;
  detail: unknown;
}

export interface ChatResponse {
  session_id: string;
  reply: string;
  tool_trace: ToolTraceEntry[];
  cart: Cart | null;
  preview: OrderPreview | null;
  active_order: Order | null;
  clarifying_question: boolean;
  awaiting_confirmation: boolean;
  constraint_ledger?: Record<string, unknown> | null;
  decision_trace?: DecisionTraceEntry[];
}

export interface LiveOrderUpdateEvent {
  order_id: string;
  status: string;
  note: string;
  eta_minutes: number;
  timestamp: string;
}

export interface ChatBubble {
  id: string;
  role: "user" | "assistant" | "system_event";
  content: string;
  timestamp?: string;
  tool_trace?: ToolTraceEntry[];
  decision_trace?: DecisionTraceEntry[];
  constraint_ledger?: Record<string, unknown> | null;
  preview?: OrderPreview | null;
  clarifying_question?: boolean;
  awaiting_confirmation?: boolean;
  streaming?: boolean;
  liveEvent?: LiveOrderUpdateEvent;
}

export interface GroupOrderItem {
  id: string;
  participant_name: string;
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  veg_type: string;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface GroupOrder {
  id: string;
  share_code: string;
  title: string;
  city: string;
  status: string;
  host_name: string;
  placed_order_id?: string | null;
  items: GroupOrderItem[];
  total_amount: number;
  created_at: string;
}

export interface SuggestionsResponse {
  slot: string;
  weather: string;
  greeting: string;
  suggestions: Array<{
    dish_id: string;
    dish_name: string;
    restaurant_id: string;
    restaurant_name: string;
    cuisine: string;
    price: number;
    eta_minutes: number;
    spice_level: number;
    veg_type: string;
  }>;
  usuals: {
    has_history: boolean;
    usual_dishes: Array<{
      dish_id: string;
      dish_name: string;
      restaurant_id: string;
      restaurant_name: string;
      price: number;
      order_count: number;
    }>;
    favorite_restaurants: Array<{
      restaurant_id: string;
      restaurant_name: string;
      cuisine: string;
      order_count: number;
    }>;
  };
}

export interface SafetyAuditEntry {
  id?: string;
  event_type?: string;
  action?: string;
  reason?: string;
  dish_name?: string;
  restaurant_name?: string;
  blocked?: boolean;
  details?: Record<string, unknown>;
  created_at?: string;
  [key: string]: unknown;
}

export interface McpObservabilityEntry {
  id?: string;
  tool_name?: string;
  ok?: boolean;
  duration_ms?: number;
  error_code?: string | null;
  summary?: string;
  created_at?: string;
  [key: string]: unknown;
}
