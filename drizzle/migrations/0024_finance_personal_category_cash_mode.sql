ALTER TABLE public.expenses DROP CONSTRAINT expenses_category_check;
UPDATE public.expenses SET category = 'Personal' WHERE category = 'Other Operations / Misc';
ALTER TABLE public.expenses ADD CONSTRAINT expenses_category_check CHECK (category IN ('One Time Capital Cost','Fuel','Packaging Material','Staff Salary & Expenses','Purchase','Repayment','Courier / Freight Charges','Maintenance & Repairs','Personal'));
ALTER TABLE public.expenses DROP CONSTRAINT expenses_payment_mode_check;
ALTER TABLE public.expenses ADD CONSTRAINT expenses_payment_mode_check CHECK (payment_mode IN ('NEFT','Credit Card','GPay','Other','Cash','UPI / GPay / PhonePe','Net Banking (NEFT/RTGS/IMPS)','Debit/Credit Card','Cheque'));