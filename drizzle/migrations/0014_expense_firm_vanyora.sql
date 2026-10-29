ALTER TABLE public.expenses DROP CONSTRAINT IF EXISTS expenses_firm_check;
UPDATE public.expenses SET firm = 'Vanyora' WHERE firm = 'Vanmora';
ALTER TABLE public.expenses ADD CONSTRAINT expenses_firm_check CHECK (firm IN ('Krishivanta','Vrikshaa','Evergreen Agro And Gardening Mall','Baghban Mart','Vanyora'));