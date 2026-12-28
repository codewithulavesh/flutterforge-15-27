-- Run on a Studio Supabase database with the existing projects, project_files and project_versions schema.
CREATE OR REPLACE FUNCTION public.ff_apply_verified_source(
    target_project uuid,
    expected_source jsonb,
    verified_source jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
    current_source jsonb;
    next_version integer;
BEGIN
    IF expected_source IS NULL OR verified_source IS NULL
        OR jsonb_typeof(expected_source) IS DISTINCT FROM 'object'
        OR jsonb_typeof(verified_source) IS DISTINCT FROM 'object'
        OR octet_length(expected_source::text) > 8000000
        OR octet_length(verified_source::text) > 8000000 THEN
        RAISE EXCEPTION 'Invalid source snapshot' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1 FROM jsonb_each(verified_source) AS entry
        WHERE jsonb_typeof(entry.value) <> 'string' OR length(entry.key) > 240
            OR entry.key !~ '^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$'
            OR entry.key ~ '(^|/)\.\.?(/|$)'
    ) THEN
        RAISE EXCEPTION 'Invalid source path or content' USING ERRCODE = '22023';
    END IF;

    PERFORM 1 FROM public.projects
        WHERE id = target_project AND user_id = auth.uid()
        FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Project is unavailable' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public.project_files WHERE project_id = target_project ORDER BY path FOR UPDATE;
    SELECT coalesce(jsonb_object_agg(path, content), '{}'::jsonb)
        INTO current_source FROM public.project_files
        WHERE project_id = target_project AND NOT is_directory;

    IF current_source = verified_source THEN
        RETURN;
    END IF;
    IF current_source IS DISTINCT FROM expected_source THEN
        RAISE EXCEPTION 'Studio source has changed. Download the verified ZIP to review or merge it.'
            USING ERRCODE = '40001';
    END IF;

    DELETE FROM public.project_files
        WHERE project_id = target_project AND NOT is_directory AND NOT (verified_source ? path);

    INSERT INTO public.project_files AS existing (project_id, path, content, file_type, is_directory)
        SELECT target_project, entry.key, entry.value, nullif(substring(entry.key from '\.([A-Za-z0-9_-]+)$'), ''), false
        FROM jsonb_each_text(verified_source) AS entry
        ON CONFLICT (project_id, path) DO UPDATE SET
            content = excluded.content, file_type = excluded.file_type,
            is_directory = false, updated_at = now()
        WHERE existing.is_directory OR existing.content IS DISTINCT FROM excluded.content;

    SELECT coalesce(max(version_number), 0) + 1 INTO next_version
        FROM public.project_versions WHERE project_id = target_project;
    INSERT INTO public.project_versions (project_id, version_number, label, description, file_snapshot)
        SELECT target_project, next_version, 'Before engine changes', 'Python engine output',
            coalesce(jsonb_object_agg(entry.key, jsonb_build_object('content', entry.value)), '{}'::jsonb)
        FROM jsonb_each_text(expected_source) AS entry;
    INSERT INTO public.project_versions (project_id, version_number, label, description, file_snapshot)
        SELECT target_project, next_version + 1, 'Verified engine output', 'Python engine output',
            coalesce(jsonb_object_agg(entry.key, jsonb_build_object('content', entry.value)), '{}'::jsonb)
        FROM jsonb_each_text(verified_source) AS entry;
END;
$function$;

REVOKE ALL ON FUNCTION public.ff_apply_verified_source(uuid, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ff_apply_verified_source(uuid, jsonb, jsonb) TO authenticated;
