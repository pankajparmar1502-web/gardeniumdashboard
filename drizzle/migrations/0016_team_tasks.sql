CREATE TABLE public.team_members (name text PRIMARY KEY, phone text NOT NULL DEFAULT '');
GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_members TO authenticated;
GRANT ALL ON public.team_members TO service_role;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff all team_members" ON public.team_members FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));
INSERT INTO public.team_members(name) VALUES ('Meghana'),('Badal'),('Naitry'),('Komal'),('Ganpat'),('Shakil'),('Pritesh'),('Tisha');

CREATE TABLE public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) > 0),
  assigned_to text NOT NULL REFERENCES public.team_members(name) ON UPDATE CASCADE,
  priority text NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Urgent','Normal','Low')),
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','In Progress','Completed')),
  due_date date,
  notes text NOT NULL DEFAULT '',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO authenticated;
GRANT ALL ON public.tasks TO service_role;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff all tasks" ON public.tasks FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));