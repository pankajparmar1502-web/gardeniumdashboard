ALTER TABLE public.team_members ADD COLUMN IF NOT EXISTS pin text, ADD COLUMN IF NOT EXISTS salary_type text NOT NULL DEFAULT 'monthly', ADD COLUMN IF NOT EXISTS salary_rate numeric NOT NULL DEFAULT 0;
UPDATE public.team_members SET pin = lpad((floor(random()*9000)+1000)::int::text,4,'0') WHERE pin IS NULL;
CREATE TABLE public.staff_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_name text NOT NULL REFERENCES public.team_members(name) ON UPDATE CASCADE ON DELETE CASCADE,
  work_date date NOT NULL,
  status text NOT NULL DEFAULT 'Present' CHECK (status IN ('Present','Half Day','Absent','Leave')),
  in_at timestamptz,
  out_at timestamptz,
  in_distance_m integer,
  out_distance_m integer,
  note text,
  manual boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_name, work_date)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_attendance TO authenticated;
GRANT ALL ON public.staff_attendance TO service_role;
ALTER TABLE public.staff_attendance ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff manage attendance" ON public.staff_attendance FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));