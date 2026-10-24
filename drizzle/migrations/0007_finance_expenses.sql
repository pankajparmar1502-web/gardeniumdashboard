CREATE TABLE public.expenses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 expense_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
 firm text NOT NULL CHECK (firm IN ('Krishivanta','Vrikshaa','Evergreen Agro And Gardening Mall','Baghban Mart','Green Hub Garden Store')),
 category text NOT NULL CHECK (category IN ('One Time Capital Cost','Fuel','Packaging Material','Staff Salary & Expenses','Purchase','Courier / Freight Charges','Maintenance & Repairs','Other Operations / Misc')),
 amount numeric(14,2) NOT NULL CHECK (amount > 0),
 payment_mode text NOT NULL CHECK (payment_mode IN ('UPI / GPay / PhonePe','Net Banking (NEFT/RTGS/IMPS)','Cash','Debit/Credit Card','Cheque')),
 paid_to text NOT NULL DEFAULT '',
 bill_number text NOT NULL DEFAULT '',
 remark text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by uuid NOT NULL DEFAULT auth.uid(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.expenses TO authenticated;
GRANT ALL ON public.expenses TO service_role;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read expenses" ON public.expenses FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "staff add expenses" ON public.expenses FOR INSERT TO authenticated WITH CHECK (public.is_staff(auth.uid()) AND created_by = auth.uid());
CREATE POLICY "staff update expenses" ON public.expenses FOR UPDATE TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));
CREATE POLICY "staff delete expenses" ON public.expenses FOR DELETE TO authenticated USING (public.is_staff(auth.uid()));
CREATE INDEX expenses_date_idx ON public.expenses (expense_date DESC, created_at DESC, id);
CREATE FUNCTION public.stamp_expense_update() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at; NEW.updated_at := now(); RETURN NEW; END; $$;
CREATE TRIGGER stamp_expense_update BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.stamp_expense_update();