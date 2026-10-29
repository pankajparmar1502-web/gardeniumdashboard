DO $$ DECLARE c text; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='public.expenses'::regclass AND contype='c' AND pg_get_constraintdef(oid) ILIKE '%firm%' LOOP
    EXECUTE format('ALTER TABLE public.expenses DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE public.expenses ADD CONSTRAINT expenses_firm_check CHECK (firm IN ('Krishivanta','Vrikshaa','Evergreen Agro And Gardening Mall','Baghban Mart','Vanmora'));