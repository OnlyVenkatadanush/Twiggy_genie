"""ORM models for Twiggy commerce, MCP confirmations, chat sessions, and group orders."""

from datetime import datetime, timezone
import uuid

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120), default="Twiggy User")
    password_hash: Mapped[str] = mapped_column(String(255))
    city: Mapped[str] = mapped_column(String(64), default="Bengaluru", index=True)
    address: Mapped[str] = mapped_column(String(255), default="MG Road, Bengaluru")
    lat: Mapped[float] = mapped_column(Float, default=12.96801)
    lng: Mapped[float] = mapped_column(Float, default=77.58710)
    diet: Mapped[str] = mapped_column(String(32), default="veg")  # veg | jain | eggetarian | nonveg
    allergens: Mapped[list[str]] = mapped_column(JSON, default=list)
    budget: Mapped[int] = mapped_column(Integer, default=500)
    cart_version: Mapped[int] = mapped_column(Integer, default=1)
    failed_checkout_attempts: Mapped[int] = mapped_column(Integer, default=0)
    proactive_opt_in: Mapped[bool] = mapped_column(Boolean, default=False)
    is_eval_user: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    tokens: Mapped[list["ApiToken"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    cart_items: Mapped[list["CartItem"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    orders: Mapped[list["Order"]] = relationship(back_populates="user", cascade="all, delete-orphan")


class ApiToken(Base):
    __tablename__ = "api_tokens"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    label: Mapped[str] = mapped_column(String(64), default="session")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    user: Mapped["User"] = relationship(back_populates="tokens")


class Restaurant(Base):
    __tablename__ = "restaurants"

    id: Mapped[str] = mapped_column(String(16), primary_key=True)  # R001..R120
    name: Mapped[str] = mapped_column(String(160), index=True)
    city: Mapped[str] = mapped_column(String(64), index=True)
    cuisine: Mapped[str] = mapped_column(String(64), index=True)
    description: Mapped[str] = mapped_column(Text, default="")
    lat: Mapped[float] = mapped_column(Float)
    lng: Mapped[float] = mapped_column(Float)
    rating: Mapped[float] = mapped_column(Float, index=True)
    open_hours: Mapped[str] = mapped_column(String(32), default="10:00-23:00")
    is_open: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    price_band: Mapped[int] = mapped_column(Integer, default=2)

    dishes: Mapped[list["Dish"]] = relationship(back_populates="restaurant", cascade="all, delete-orphan")


class Dish(Base):
    __tablename__ = "dishes"

    id: Mapped[str] = mapped_column(String(16), primary_key=True)  # D0001..D3000
    restaurant_id: Mapped[str] = mapped_column(ForeignKey("restaurants.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160), index=True)
    veg_type: Mapped[str] = mapped_column(String(16), index=True)  # veg | egg | nonveg
    jain_friendly: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    spice_level: Mapped[int] = mapped_column(Integer, default=2, index=True)
    allergens: Mapped[list[str]] = mapped_column(JSON, default=list)
    allergen_data_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    price: Mapped[int] = mapped_column(Integer, index=True)
    prep_minutes: Mapped[int] = mapped_column(Integer, default=15)
    rating: Mapped[float] = mapped_column(Float, default=4.0)

    restaurant: Mapped["Restaurant"] = relationship(back_populates="dishes")


class CartItem(Base):
    __tablename__ = "cart_items"
    __table_args__ = (UniqueConstraint("user_id", "dish_id", name="uq_cart_user_dish"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id", ondelete="CASCADE"), index=True)
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    user: Mapped["User"] = relationship(back_populates="cart_items")
    dish: Mapped["Dish"] = relationship()


class OrderConfirmation(Base):
    __tablename__ = "order_confirmations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # conf_<random>
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    cart_hash: Mapped[str] = mapped_column(String(64))
    cart_version: Mapped[int] = mapped_column(Integer, default=1)
    subtotal: Mapped[int] = mapped_column(Integer, default=0)
    total_amount: Mapped[int] = mapped_column(Integer)
    requires_high_value_confirm: Mapped[bool] = mapped_column(Boolean, default=False)
    eta_minutes: Mapped[int] = mapped_column(Integer)
    items_snapshot: Mapped[list[dict]] = mapped_column(JSON, default=list)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Order(Base):
    __tablename__ = "orders"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)  # ORD-XXXXXX
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    confirmation_id: Mapped[str] = mapped_column(String(64), unique=True)
    status: Mapped[str] = mapped_column(String(32), default="PLACED", index=True)
    total_amount: Mapped[int] = mapped_column(Integer)
    eta_minutes: Mapped[int] = mapped_column(Integer)
    delivery_address: Mapped[str] = mapped_column(String(255))
    city: Mapped[str] = mapped_column(String(64))
    items_snapshot: Mapped[list[dict]] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    user: Mapped["User"] = relationship(back_populates="orders")
    events: Mapped[list["OrderEvent"]] = relationship(
        back_populates="order", cascade="all, delete-orphan", order_by="OrderEvent.created_at"
    )


class OrderEvent(Base):
    __tablename__ = "order_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(32))
    note: Mapped[str] = mapped_column(String(255), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    order: Mapped["Order"] = relationship(back_populates="events")


class GroupOrder(Base):
    __tablename__ = "group_orders"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    share_code: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    host_user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120), default="Team Lunch")
    city: Mapped[str] = mapped_column(String(64), default="Bengaluru")
    status: Mapped[str] = mapped_column(String(24), default="OPEN")  # OPEN | LOCKED | ORDERED
    budget_limit: Mapped[int | None] = mapped_column(Integer, nullable=True)
    placed_order_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    items: Mapped[list["GroupOrderItem"]] = relationship(back_populates="group_order", cascade="all, delete-orphan")
    participants: Mapped[list["GroupParticipant"]] = relationship(back_populates="group_order", cascade="all, delete-orphan")
    votes: Mapped[list["GroupVote"]] = relationship(back_populates="group_order", cascade="all, delete-orphan")


class GroupOrderItem(Base):
    __tablename__ = "group_order_items"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    group_order_id: Mapped[str] = mapped_column(ForeignKey("group_orders.id", ondelete="CASCADE"), index=True)
    participant_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    participant_name: Mapped[str] = mapped_column(String(80))
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id", ondelete="CASCADE"))
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    approved: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    group_order: Mapped["GroupOrder"] = relationship(back_populates="items")
    dish: Mapped["Dish"] = relationship()


class ChatSession(Base):
    __tablename__ = "chat_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(160), default="New Order Chat")
    pending_confirmation_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    pending_high_value_prompted: Mapped[bool] = mapped_column(Boolean, default=False)
    constraint_ledger: Mapped[dict] = mapped_column(JSON, default=dict)
    conversation_state: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    messages: Mapped[list["ChatMessage"]] = relationship(
        back_populates="session", cascade="all, delete-orphan", order_by="ChatMessage.created_at"
    )


class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    session_id: Mapped[str] = mapped_column(ForeignKey("chat_sessions.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(24))  # user | assistant
    content: Mapped[str] = mapped_column(Text)
    tool_trace: Mapped[list[dict]] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    session: Mapped["ChatSession"] = relationship(back_populates="messages")


class SafetyAuditLog(Base):
    __tablename__ = "safety_audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    action: Mapped[str] = mapped_column(String(64), index=True)
    requested_item: Mapped[str] = mapped_column(String(255), default="")
    decision: Mapped[str] = mapped_column(String(32), index=True)  # ALLOW | BLOCK | REQUIRE_CLARIFICATION | REQUIRE_USER_CONFIRMATION
    reason_codes: Mapped[list[str]] = mapped_column(JSON, default=list)
    cart_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    order_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    correlation_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class GroupParticipant(Base):
    __tablename__ = "group_participants"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    group_order_id: Mapped[str] = mapped_column(ForeignKey("group_orders.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(80))
    diet: Mapped[str] = mapped_column(String(32), default="veg")
    allergens: Mapped[list[str]] = mapped_column(JSON, default=list)
    role: Mapped[str] = mapped_column(String(24), default="participant")  # host | participant
    invite_token_hash: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    token_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    approved: Mapped[bool] = mapped_column(Boolean, default=True)
    removed: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    group_order: Mapped["GroupOrder"] = relationship(back_populates="participants")


class GroupVote(Base):
    __tablename__ = "group_votes"
    __table_args__ = (UniqueConstraint("group_order_id", "participant_id", "restaurant_id", name="uq_group_vote"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    group_order_id: Mapped[str] = mapped_column(ForeignKey("group_orders.id", ondelete="CASCADE"), index=True)
    participant_id: Mapped[str] = mapped_column(String(36), index=True)
    restaurant_id: Mapped[str] = mapped_column(ForeignKey("restaurants.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    group_order: Mapped["GroupOrder"] = relationship(back_populates="votes")


class McpAuditLog(Base):
    __tablename__ = "mcp_audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    correlation_id: Mapped[str] = mapped_column(String(64), index=True)
    tool_name: Mapped[str] = mapped_column(String(64), index=True)
    user_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    client_label: Mapped[str] = mapped_column(String(80), default="mcp_client")
    duration_ms: Mapped[float] = mapped_column(Float, default=0.0)
    success: Mapped[bool] = mapped_column(Boolean, default=True)
    error_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    request_summary: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class UserPreferenceSignal(Base):
    __tablename__ = "user_preference_signals"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    signal_type: Mapped[str] = mapped_column(String(32))  # accepted | rejected | ordered
    cuisine: Mapped[str | None] = mapped_column(String(64), nullable=True)
    dish_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    spice_level: Mapped[int | None] = mapped_column(Integer, nullable=True)
    price: Mapped[int | None] = mapped_column(Integer, nullable=True)
    weight: Mapped[float] = mapped_column(Float, default=1.0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RateLimitEvent(Base):
    __tablename__ = "rate_limit_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    bucket_key: Mapped[str] = mapped_column(String(160), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
