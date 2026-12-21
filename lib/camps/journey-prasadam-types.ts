export interface JourneyPrasadamSlot {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  label?: string;
  isActive: boolean;
}

export interface JourneyPrasadamItem {
  id: string;
  name: string;
  price: number;
  description?: string;
  isActive: boolean;
}

export interface JourneyPrasadamCustomField {
  id: string;
  label: string;
  type: 'text' | 'number' | 'select';
  required: boolean;
  options?: string[];
}

export interface JourneyPrasadamConfig {
  campId: string;
  isEnabled: boolean;
  collectionLocation: string;
  instructions: string;
  slots: JourneyPrasadamSlot[];
  items: JourneyPrasadamItem[];
  customFields: JourneyPrasadamCustomField[];
  surchargePercent: number;
}

export interface JourneyPrasadamOrderItem {
  itemId: string;
  name: string;
  price: number;
  quantity: number;
  subtotal: number;
}

export interface JourneyPrasadamOrder {
  id: string;
  camp_id: string;
  user_id?: string | null;
  poc_name: string;
  center_name: string;
  temple_name?: string;
  phone: string;
  email: string;
  slot_id: string;
  slot_date: string;
  slot_time: string;
  collection_location: string;
  items: JourneyPrasadamOrderItem[];
  total_meal_count: number;
  custom_field_values: Record<string, any>;
  base_amount: number;
  surcharge_percent: number;
  surcharge_amount: number;
  total_paid: number;
  payment_method: string;
  payment_status: string;
  razorpay_order_id?: string | null;
  razorpay_payment_id?: string | null;
  is_collected: boolean;
  collected_at?: string | null;
  collected_by?: string | null;
  collected_by_name?: string | null;
  created_at: string;
  updated_at?: string;
}

export function formatSlotTimeRange(slot: Pick<JourneyPrasadamSlot, 'startTime' | 'endTime' | 'label'>): string {
  const base = slot.endTime ? `${slot.startTime} - ${slot.endTime}` : slot.startTime;
  return slot.label ? `${base} (${slot.label})` : base;
}
