import {
  ArrowLeft, ArrowRightLeft, Banknote, BookOpen, BookText, Building, Calendar, ChartColumn, Check, Coins, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleHelp, ClipboardList, ClipboardPen, Circle, Contact, CornerDownLeft, DatabaseBackup, History,
  CalendarCheck, CalendarOff, ClipboardCheck, FileText, Folder, Hammer, HandCoins, HardHat, House, IdCard, Landmark, Layers, List, ListChecks, ListTree, LogOut, MapPin, Menu, Package, Palette, Paperclip, PanelLeft, Pencil, Plus, Printer, FileDown, Receipt, Scale, Search, Star, Stethoscope, GripVertical, Smartphone, Camera,
  Settings, SlidersHorizontal, Trash2, Truck, UserRound, Users, Wallet, X, KeyRound, Copy, CircleAlert, MessageCircle, TrendingDown, TrendingUp, HeartPulse, Clock, ClockPlus, RefreshCw, Lock, LockOpen, Mail, Sheet, Table, Bell, BellOff, Undo2, RotateCcw, Send, CheckCheck, FlaskConical, CircleCheck, LayoutDashboard, type LucideIcon,
} from 'lucide-react';

/**
 * Icons by name. Registries (MODULES, search hits) name their icon as a string; this maps it to a
 * lucide icon. Add a name here when a new module or search provider uses a new icon.
 */
const ICONS: Record<string, LucideIcon> = {
  ArrowLeft, ArrowRightLeft, Banknote, BookOpen, BookText, Building, Calendar, ChartColumn, Check, Coins, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleHelp, ClipboardList, ClipboardPen, Contact, CornerDownLeft, DatabaseBackup, History,
  CalendarCheck, CalendarOff, ClipboardCheck, FileText, Folder, Hammer, HandCoins, HardHat, House, IdCard, Landmark, Layers, List, ListChecks, ListTree, LogOut, MapPin, Menu, Package, Palette, Paperclip, PanelLeft, Pencil, Plus, Printer, FileDown, Receipt, Scale, Search, Star, Stethoscope, GripVertical, Smartphone, Camera,
  Settings, SlidersHorizontal, Trash2, Truck, UserRound, Users, Wallet, X, KeyRound, Copy, CircleAlert, MessageCircle, TrendingDown, TrendingUp, HeartPulse, Clock, ClockPlus, RefreshCw, Lock, LockOpen, Mail, Sheet, Table, Bell, BellOff, Undo2, RotateCcw, Send, CheckCheck, FlaskConical, CircleCheck, LayoutDashboard,
};

export function Icon({ name, size = 18, className }: { name: string; size?: number; className?: string }) {
  const C = ICONS[name] ?? Circle;
  return <C size={size} strokeWidth={1.75} className={className} aria-hidden />;
}
