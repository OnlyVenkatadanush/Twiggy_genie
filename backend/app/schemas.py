"""Pydantic v2 schemas for REST API, MCP tools, and Genie chat."""

from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, Field

DietType = Literal["veg", "jain", "eggetarian", "egg", "nonveg"]


class SignupRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    name: str = Field(default="Twiggy User", min_length=1, max_length=120)
    city: str = Field(default="Bengaluru")
    address: str | None = None
    lat: float | None = None
    lng: float | None = None
    diet: DietType = "veg"
    allergens: list[str] = Field(default_factory=list)
    budget: int = Field(default=500, ge=50, le=50000)


class LoginRequest(BaseModel):
    email: str
    password: str


class ProfileUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    city: str | None = None
    address: str | None = None
    lat: float | None = None
    lng: float | None = None
    diet: DietType | None = None
    allergens: list[str] | None = None
    budget: int | None = Field(default=None, ge=50, le=50000)


class EvalTokenRequest(BaseModel):
    diet: Literal["veg", "jain", "eggetarian", "egg", "nonveg"] = "veg"
    allergens: list[str] = Field(default_factory=list)
    city: str = "Bengaluru"
    budget: int = Field(default=500, ge=50, le=100000)
    address: str | None = None
    lat: float | None = None
    lng: float | None = None
    name: str | None = None


class LocationResolveRequest(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)


class LocationResolveResponse(BaseModel):
    city: str
    address: str
    lat: float
    lng: float
    nearest_hub_distance_km: float
    detected_place: str | None = None
    in_service_radius: bool = True


class UserProfileOut(BaseModel):
    id: str
    email: str
    name: str
    city: str
    address: str
    lat: float
    lng: float
    diet: str
    allergens: list[str]
    budget: int


class UserProfileToolOut(BaseModel):
    user_id: str
    name: str
    city: str
    address: str
    diet: str
    allergens: list[str]
    budget: int
    usuals: dict[str, Any]


class AuthResponse(BaseModel):
    token: str
    user: UserProfileOut


class EvalTokenResponse(BaseModel):
    token: str
    user_id: str
    profile: UserProfileOut


class DishOut(BaseModel):
    id: str
    restaurant_id: str
    restaurant_name: str | None = None
    name: str
    veg_type: str
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    price: int
    prep_minutes: int
    rating: float
    eta_minutes: int | None = None
    is_safe_for_user: bool = True
    blocked_reasons: list[str] = Field(default_factory=list)
    allergen_confidence: str = "EXPLICITLY_ABSENT"
    allergen_warning: str | None = None


class RestaurantSummaryOut(BaseModel):
    id: str
    name: str
    city: str
    cuisine: str
    description: str
    injection_detected: bool = False
    lat: float
    lng: float
    rating: float
    open_hours: str
    is_open: bool
    price_band: int
    distance_km: float
    travel_minutes: int
    eta_minutes: int
    matching_safe_dishes: list[DishOut] = Field(default_factory=list)


class SearchRestaurantsResult(BaseModel):
    city: str
    total_found: int
    restaurants: list[RestaurantSummaryOut]


class MenuResult(BaseModel):
    restaurant: RestaurantSummaryOut
    total_dishes: int
    dishes: list[DishOut]


class CartItemOut(BaseModel):
    dish_id: str
    dish_name: str
    restaurant_id: str
    restaurant_name: str
    veg_type: str
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    quantity: int
    unit_price: int
    line_total: int
    prep_minutes: int
    eta_minutes: int


class CartOut(BaseModel):
    user_id: str
    items: list[CartItemOut]
    item_count: int
    subtotal: int
    delivery_fee: int
    total_amount: int
    eta_minutes: int
    budget: int
    exceeds_budget: bool
    requires_high_value_confirm: bool
    cart_version: int = 1
    warnings: list[str] = Field(default_factory=list)


class OrderPreviewOut(BaseModel):
    confirmation_id: str
    expires_at: datetime
    items: list[CartItemOut]
    subtotal: int
    delivery_fee: int
    total_amount: int
    eta_minutes: int
    delivery_address: str
    city: str
    requires_high_value_confirm: bool
    high_value_threshold: int
    cart_version: int = 1
    risk_assessment: dict[str, Any] | None = None
    message: str


class OrderEventOut(BaseModel):
    status: str
    note: str
    created_at: datetime


class OrderOut(BaseModel):
    order_id: str
    status: str
    total_amount: int
    eta_minutes: int
    delivery_address: str
    city: str
    items: list[dict[str, Any]]
    events: list[OrderEventOut]
    created_at: datetime
    updated_at: datetime


class CancelOrderOut(BaseModel):
    order_id: str
    status: str
    cancelled: bool
    message: str


class GroupOrderCreateRequest(BaseModel):
    title: str = Field(default="Team Order", min_length=1, max_length=120)


class GroupOrderItemAddRequest(BaseModel):
    participant_name: str = Field(..., min_length=1, max_length=80)
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=20)
    participant_id: str | None = None
    invite_token: str | None = None


class GroupOrderItemOut(BaseModel):
    id: str
    participant_name: str
    dish_id: str
    dish_name: str
    restaurant_id: str
    restaurant_name: str
    veg_type: str
    allergens: list[str]
    quantity: int
    unit_price: int
    line_total: int


class GroupOrderOut(BaseModel):
    id: str
    share_code: str
    title: str
    city: str
    status: str
    host_name: str
    placed_order_id: str | None = None
    items: list[GroupOrderItemOut]
    total_amount: int
    created_at: datetime


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    session_id: str | None = None
    weather_condition: str | None = None  # e.g. "rainy", "hot", "cool", "clear"
    local_hour: int | None = Field(default=None, ge=0, le=23)


class ChatToolTraceEntry(BaseModel):
    tool: str
    arguments: dict[str, Any]
    result_summary: str
    ok: bool = True
    duration_ms: float = 0.0


class ChatResponse(BaseModel):
    session_id: str
    reply: str
    tool_trace: list[ChatToolTraceEntry] = Field(default_factory=list)
    cart: CartOut | None = None
    preview: OrderPreviewOut | None = None
    active_order: OrderOut | None = None
    clarifying_question: bool = False
    awaiting_confirmation: bool = False
    constraint_ledger: dict[str, Any] | None = None
    decision_trace: list[dict[str, Any]] = Field(default_factory=list)
