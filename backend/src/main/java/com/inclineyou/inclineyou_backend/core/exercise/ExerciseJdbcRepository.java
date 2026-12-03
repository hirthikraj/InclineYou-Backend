package com.inclineyou.inclineyou_backend.core.exercise;

import com.inclineyou.inclineyou_backend.core.exercise.dto.ExerciseItem;
import com.inclineyou.inclineyou_backend.core.exercise.dto.ExerciseMeta;
import com.inclineyou.inclineyou_backend.core.exercise.dto.ExerciseMeta.EquipmentGroup;
import com.inclineyou.inclineyou_backend.core.exercise.dto.ExerciseMeta.EquipmentItem;
import com.inclineyou.inclineyou_backend.core.exercise.dto.ExerciseMeta.Facet;
import com.inclineyou.inclineyou_backend.core.exercise.dto.ExerciseRequest;
import com.inclineyou.inclineyou_backend.core.exercise.dto.PatchExerciseRequest;
import com.inclineyou.inclineyou_backend.shared.wire.Patch;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * The SQL on {@code exercise}: the library search and its facets, one exercise,
 * and the writes on a trainer's own custom rows. A trainer sees the global
 * library ({@code origin = 'inclineyou'}) plus their customs that are not
 * deleted; nothing here ever writes a global row.
 */
@Repository
@RequiredArgsConstructor
public class ExerciseJdbcRepository {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final TypeReference<List<String>> STRINGS = new TypeReference<>() {};

    /** What every read selects; {@code description} and {@code form_cues} are dropped from a list by {@code summary()}. */
    private static final String COLUMNS = """
            e.id::text AS id, e.name, e.muscle_group, e.body_part, e.target, e.secondary_targets::text AS secondary_targets,
            e.equipment, e.movement_pattern, e.level, e.log_type, e.origin, e.status, e.created_at, e.updated_at,
            e.description, e.form_cues::text AS form_cues, e.metadata::text AS metadata""";

    private static final String VISIBLE = "e.deleted_at IS NULL AND (e.origin = 'inclineyou' OR e.trainer_id = :tid::uuid)";

    private final NamedParameterJdbcTemplate jdbc;

    /** A search hit with the two numbers the next page resumes from. */
    public record Hit(ExerciseItem item, int tier, String similarity) {}

    /** The filters of a list read, already validated. {@code q} is raw text; this class escapes it. */
    public record Filter(String q, List<String> bodyPart, List<String> equipment, List<String> level, Boolean custom,
                         List<String> equipmentKey, List<String> equipmentCategory, List<String> target,
                         List<String> secondary, List<String> pattern, List<String> logType, List<String> category) {}

    /** Where the previous page stopped. {@code tier} and {@code similarity} are unused without a {@code q}. */
    public record After(int tier, String similarity, String name, UUID id) {}

    private static final RowMapper<ExerciseItem> ITEM = (rs, i) -> {
        Timestamp updated = rs.getTimestamp("updated_at");
        return new ExerciseItem(rs.getString("id"), rs.getString("name"), rs.getString("muscle_group"),
                rs.getString("body_part"), rs.getString("target"), list(rs.getString("secondary_targets")),
                rs.getString("equipment"), rs.getString("movement_pattern"), rs.getString("level"),
                rs.getString("log_type"), "trainer".equals(rs.getString("origin")), rs.getString("status"),
                rs.getTimestamp("created_at").getTime(), String.valueOf(updated.getTime()),
                rs.getString("description"), list(rs.getString("form_cues")),
                metaList(rs.getString("metadata"), "aliases"), metaList(rs.getString("metadata"), "commonMistakes"),
                metaList(rs.getString("metadata"), "safety"), metaList(rs.getString("metadata"), "equipmentNeeded"),
                metaString(rs.getString("metadata"), "category"), metaObject(rs.getString("metadata")));
    };

    /* ─────────────────────────────────────────────────────────────── reads ── */

    /** {@code limit + 1} rows so the caller can tell whether another page exists. */
    public List<Hit> search(UUID trainerId, Filter f, After after, int limit) {
        var p = params(trainerId, f);
        boolean ranked = f.q() != null;
        String where = where(f) + (after == null ? "" : keyset(after, ranked, p));
        String rank = ranked
                ? ", CASE WHEN e.name ILIKE :prefix ESCAPE '\\' THEN 1 ELSE 0 END AS tier,"
                + " round(similarity(e.name, :q)::numeric, 4)::text AS sim"
                : ", 0 AS tier, '0' AS sim";
        String order = ranked ? "tier DESC, round(similarity(e.name, :q)::numeric, 4) DESC, e.name, e.id" : "e.name, e.id";
        p.addValue("limit", limit + 1);
        return jdbc.query("SELECT " + COLUMNS + rank + " FROM exercise e WHERE " + where + " ORDER BY " + order
                + " LIMIT :limit", p, (rs, i) -> new Hit(ITEM.mapRow(rs, i).summary(), rs.getInt("tier"), rs.getString("sim")));
    }

    public int count(UUID trainerId, Filter f) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM exercise e WHERE " + where(f), params(trainerId, f), Integer.class);
        return n == null ? 0 : n;
    }

    public Optional<ExerciseItem> find(UUID trainerId, UUID id) {
        return jdbc.query("SELECT " + COLUMNS + " FROM exercise e WHERE e.id = :id::uuid AND " + VISIBLE,
                new MapSqlParameterSource("id", id.toString()).addValue("tid", trainerId.toString()), ITEM)
                .stream().findFirst();
    }

    /** One facet, counted over what the caller can see: {@code column} is one of ours, never the caller's. */
    public List<Facet> facet(UUID trainerId, String column) {
        return facetOf(trainerId, "e." + column);
    }

    /** The same over an expression of ours (a coalesce, a field of {@code metadata}); never the caller's text. */
    public List<Facet> facetOf(UUID trainerId, String expr) {
        return jdbc.query("SELECT " + expr + " AS id, count(*) AS n FROM exercise e WHERE " + VISIBLE
                + " AND " + expr + " IS NOT NULL GROUP BY " + expr + " ORDER BY n DESC, id",
                Map.of("tid", trainerId.toString()), (rs, i) -> new Facet(rs.getString("id"), rs.getInt("n")));
    }

    /**
     * Exercises per main muscle under a filter (the body map's live counts). The caller passes a filter with no muscle
     * in it, since what is counted IS the muscle.
     */
    public List<Facet> targetCounts(UUID trainerId, Filter f) {
        return jdbc.query("SELECT lower(e.target) AS id, count(*) AS n FROM exercise e WHERE " + where(f)
                + " AND e.target IS NOT NULL GROUP BY lower(e.target) ORDER BY n DESC, id",
                params(trainerId, f), (rs, i) -> new Facet(rs.getString("id"), rs.getInt("n")));
    }

    /** The same by each muscle an exercise also works: one exercise counts once under each of its secondary muscles. */
    public List<Facet> secondaryCounts(UUID trainerId, Filter f) {
        return jdbc.query("SELECT s.v AS id, count(*) AS n FROM exercise e"
                + " CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(e.secondary_targets, '[]'::jsonb)) AS s(v)"
                + " WHERE " + where(f) + " GROUP BY s.v ORDER BY n DESC, id",
                params(trainerId, f), (rs, i) -> new Facet(rs.getString("id"), rs.getInt("n")));
    }

    /** Muscles with the body part each sits under, so a category opens onto its own muscles. */
    public List<ExerciseMeta.Muscle> muscles(UUID trainerId) {
        return jdbc.query("SELECT e.body_part, e.target, count(*) AS n FROM exercise e WHERE " + VISIBLE
                + " AND e.body_part IS NOT NULL AND e.target IS NOT NULL GROUP BY e.body_part, e.target ORDER BY n DESC, e.target",
                Map.of("tid", trainerId.toString()),
                (rs, i) -> new ExerciseMeta.Muscle(rs.getString("body_part"), rs.getString("target"), rs.getInt("n")));
    }

    /** Visible exercises per piece of equipment, in the library's own order (category, then sort_order). */
    public List<EquipmentGroup> equipmentGroups(UUID trainerId) {
        record Row(String category, String key, String name, int n, String value) {}
        var rows = jdbc.query("SELECT q.category, q.key, q.name, count(*) AS n,"
                + " COALESCE((SELECT a.legacy_value FROM equipment_alias a WHERE a.equipment_id = q.id AND lower(a.legacy_value) = lower(q.name) LIMIT 1),"
                + " (SELECT min(a.legacy_value) FROM equipment_alias a WHERE a.equipment_id = q.id), lower(q.name)) AS value"
                + " FROM exercise e JOIN equipment q ON q.id = e.equipment_id"
                + " WHERE " + VISIBLE + " AND q.is_active"
                + " GROUP BY q.id, q.category, q.key, q.name, q.sort_order ORDER BY q.sort_order, q.key",
                Map.of("tid", trainerId.toString()),
                (rs, i) -> new Row(rs.getString("category"), rs.getString("key"), rs.getString("name"), rs.getInt("n"), rs.getString("value")));
        var groups = new java.util.LinkedHashMap<String, List<EquipmentItem>>();
        for (var r : rows) groups.computeIfAbsent(r.category(), c -> new java.util.ArrayList<>()).add(new EquipmentItem(r.key(), r.name(), r.n(), r.value()));
        return groups.entrySet().stream().map(e -> new EquipmentGroup(e.getKey(), e.getValue())).toList();
    }

    public int total(UUID trainerId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM exercise e WHERE " + VISIBLE,
                Map.of("tid", trainerId.toString()), Integer.class);
        return n == null ? 0 : n;
    }

    /* ───────────────────────────────────────────── for the catalogue cache ── */

    private static final String CATALOGUE = "e.origin = 'inclineyou' AND e.deleted_at IS NULL";
    private static final String CUSTOMS = "e.origin = 'trainer' AND e.trainer_id = :tid::uuid AND e.deleted_at IS NULL";

    /** One catalogue row as the cache holds it: the list row, and the two facet inputs a list row does not carry. */
    public record CatalogueRow(ExerciseItem item, String equipmentId, String category) {}

    /**
     * The global library in the list's own order. {@code name, id} sorts by the database's collation (en_US), which
     * Java's {@code String} order does not reproduce — so the cache keeps THIS order rather than sorting itself.
     */
    public List<CatalogueRow> catalogue() {
        return jdbc.query("SELECT " + COLUMNS + ", e.equipment_id::text AS equipment_id FROM exercise e WHERE " + CATALOGUE
                        + " ORDER BY e.name, e.id",
                Map.of(), (rs, i) -> {
                    ExerciseItem full = ITEM.mapRow(rs, i);
                    return new CatalogueRow(full.summary(), rs.getString("equipment_id"), full.category());
                });
    }

    /**
     * A trainer's live customs, in list order, each with {@code before}: how many catalogue rows sort ahead of it. That
     * count is asked of the database so a custom lands among the cached rows exactly where {@code ORDER BY name, id}
     * would put it, collation and all — the cache never compares two names itself.
     */
    public record CustomRow(ExerciseItem item, String equipmentId, String category, int before) {}

    public List<CustomRow> customs(UUID trainerId) {
        return jdbc.query("SELECT " + COLUMNS + ", e.equipment_id::text AS equipment_id,"
                        + " (SELECT count(*) FROM exercise c WHERE c.origin = 'inclineyou' AND c.deleted_at IS NULL"
                        + "  AND (c.name, c.id) < (e.name, e.id)) AS before"
                        + " FROM exercise e WHERE " + CUSTOMS + " ORDER BY e.name, e.id",
                Map.of("tid", trainerId.toString()), (rs, i) -> {
                    ExerciseItem full = ITEM.mapRow(rs, i);
                    return new CustomRow(full.summary(), rs.getString("equipment_id"), full.category(), rs.getInt("before"));
                });
    }

    /** The distinct values of one facet over the catalogue, in the collation's order — the tie-break {@code facetOf} sorts by. */
    public List<String> catalogueValues(String expr) {
        return jdbc.queryForList("SELECT DISTINCT " + expr + " AS v FROM exercise e WHERE " + CATALOGUE
                + " AND " + expr + " IS NOT NULL ORDER BY v", Map.of(), String.class);
    }

    /**
     * These strings in the database's collation order — no table, just the sort — for a facet a custom has given a value
     * the catalogue never uses, so its tie-break is still the one {@code ORDER BY n DESC, id} would make.
     */
    public List<String> collated(java.util.Collection<String> values) {
        return jdbc.queryForList("SELECT v FROM unnest(ARRAY[:vals]::text[]) AS t(v) ORDER BY v",
                Map.of("vals", List.copyOf(values)), String.class);
    }

    /** Every active piece of equipment in {@code equipmentGroups}' order, with the {@code value} it reports. */
    public record EquipmentRow(String id, String category, String key, String name, String value) {}

    public List<EquipmentRow> activeEquipment() {
        return jdbc.query("SELECT q.id::text AS id, q.category, q.key, q.name,"
                        + " COALESCE((SELECT a.legacy_value FROM equipment_alias a WHERE a.equipment_id = q.id AND lower(a.legacy_value) = lower(q.name) LIMIT 1),"
                        + " (SELECT min(a.legacy_value) FROM equipment_alias a WHERE a.equipment_id = q.id), lower(q.name)) AS value"
                        + " FROM equipment q WHERE q.is_active ORDER BY q.sort_order, q.key",
                Map.of(), (rs, i) -> new EquipmentRow(rs.getString("id"), rs.getString("category"), rs.getString("key"),
                        rs.getString("name"), rs.getString("value")));
    }

    /* ────────────────────────────────────────────────────────────── writes ── */

    /** The trainer's custom exercise, locked; empty for a global one, somebody else's, or a retired one. */
    public Optional<ExerciseItem> lockCustom(UUID trainerId, UUID id) {
        return jdbc.query("SELECT " + COLUMNS + " FROM exercise e WHERE e.id = :id::uuid AND e.origin = 'trainer'"
                + " AND e.trainer_id = :tid::uuid AND e.deleted_at IS NULL FOR UPDATE",
                new MapSqlParameterSource("id", id.toString()).addValue("tid", trainerId.toString()), ITEM)
                .stream().findFirst();
    }

    /** Does this id exist, and is it the trainer's live custom? Empty when nothing has it. */
    public Optional<Boolean> ownership(UUID trainerId, UUID id) {
        return jdbc.queryForList("""
                SELECT (origin = 'trainer' AND trainer_id = :tid::uuid AND deleted_at IS NULL) FROM exercise
                WHERE id = :id::uuid
                """, Map.of("id", id.toString(), "tid", trainerId.toString()), Boolean.class).stream().findFirst();
    }

    /** Is this id a custom exercise of the trainer's that was already retired? A repeat delete is then a repeat. */
    public boolean retired(UUID trainerId, UUID id) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM exercise WHERE id = :id::uuid AND origin = 'trainer'
                               AND trainer_id = :tid::uuid AND deleted_at IS NOT NULL)
                """, Map.of("id", id.toString(), "tid", trainerId.toString()), Boolean.class));
    }

    /** A live custom of the trainer's with this name (any case), other than {@code except}. */
    public boolean nameTaken(UUID trainerId, String name, UUID except) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM exercise WHERE origin = 'trainer' AND trainer_id = :tid::uuid
                               AND deleted_at IS NULL AND lower(name) = lower(:name) AND id <> :except::uuid)
                """, Map.of("tid", trainerId.toString(), "name", name,
                "except", except == null ? new UUID(0, 0).toString() : except.toString()), Boolean.class));
    }

    /** {@code muscle_group} mirrors {@code target}, as it does on every seeded row. */
    /** Queues this trainer's custom-exercise creates behind each other until the transaction ends. */
    public void lockTrainerCustoms(UUID trainerId) {
        jdbc.query("SELECT pg_advisory_xact_lock(hashtext('exercise-custom:' || :tid))", Map.of("tid", trainerId.toString()), rs -> { });
    }

    /** The trainer's live custom exercises. */
    public int liveCustomCount(UUID trainerId) {
        Integer n = jdbc.queryForObject(
                "SELECT count(*) FROM exercise WHERE trainer_id = :tid::uuid AND origin = 'trainer' AND deleted_at IS NULL",
                Map.of("tid", trainerId.toString()), Integer.class);
        return n == null ? 0 : n;
    }

    public void insert(UUID id, UUID trainerId, ExerciseRequest r) {
        /* The library keeps these in `metadata`, and a custom exercise keeps them in the same place so the one panel and
           the one search read both. Left null when nothing was given: the column is an object or nothing. */
        var meta = new java.util.LinkedHashMap<String, Object>();
        putIfAny(meta, "aliases", r.aliases());
        putIfAny(meta, "commonMistakes", r.commonMistakes());
        putIfAny(meta, "safety", r.safety());
        putIfAny(meta, "equipmentNeeded", r.equipmentNeeded());
        jdbc.update("""
                INSERT INTO exercise (id, origin, trainer_id, name, muscle_group, body_part, target, equipment, log_type,
                                      level, description, form_cues, secondary_targets, movement_pattern, metadata, status)
                VALUES (:id::uuid, 'trainer', :tid::uuid, :name, :target, :bodyPart, :target, :equipment, :logType,
                        :level, :description, CAST(:cues AS jsonb), CAST(:secondary AS jsonb), :pattern,
                        CAST(:metadata AS jsonb), :status)
                """, new MapSqlParameterSource("id", id.toString()).addValue("tid", trainerId.toString())
                .addValue("name", r.name()).addValue("bodyPart", r.bodyPart()).addValue("target", r.target())
                .addValue("equipment", r.equipment()).addValue("logType", r.logType() == null ? "weight_reps" : r.logType())
                .addValue("level", r.level()).addValue("description", r.description())
                .addValue("cues", json(r.formCues() == null ? List.of() : r.formCues()))
                .addValue("secondary", json(r.secondaryTargets() == null ? List.of() : r.secondaryTargets()))
                .addValue("pattern", r.movementPattern())
                .addValue("metadata", meta.isEmpty() ? null : JSON.writeValueAsString(meta))
                .addValue("status", r.status() == null ? "published" : r.status()));
    }

    /** {@code expr} with {@code key} set to the sent list, or removed when it is cleared or empty. */
    private String metaKey(String expr, MapSqlParameterSource p, String key, Patch<List<String>> field) {
        if (field == null) return expr;
        List<String> v = field.value() == null ? List.of() : field.value().stream().map(String::strip).toList();
        String base = "(coalesce(" + expr + ", '{}'::jsonb) - '" + key + "')";
        if (v.isEmpty()) return base;
        p.addValue("meta_" + key, json(v));
        return "(" + base + " || jsonb_build_object('" + key + "', CAST(:meta_" + key + " AS jsonb)))";
    }

    private static void putIfAny(Map<String, Object> meta, String key, List<String> values) {
        if (values != null && !values.isEmpty()) meta.put(key, values.stream().map(String::strip).toList());
    }

    /** The fields a PATCH sent; {@code target} keeps {@code muscle_group} beside it. Always moves {@code updated_at} (a trigger). */
    public void update(UUID id, PatchExerciseRequest r) {
        var sets = new StringBuilder();
        var p = new MapSqlParameterSource("id", id.toString());
        set(sets, p, "name", r.name());
        set(sets, p, "body_part", r.bodyPart());
        set(sets, p, "target", r.target());
        if (r.target() != null) sets.append(", muscle_group = :target");
        set(sets, p, "equipment", r.equipment());
        set(sets, p, "log_type", r.logType());
        set(sets, p, "level", r.level());
        set(sets, p, "description", r.description());
        set(sets, p, "status", r.status());
        if (r.formCues() != null) {
            sets.append(", form_cues = CAST(:formCues AS jsonb)");
            p.addValue("formCues", json(r.formCues().value()));
        }
        set(sets, p, "movement_pattern", r.movementPattern());
        if (r.secondaryTargets() != null) {
            sets.append(", secondary_targets = CAST(:secondary AS jsonb)");
            p.addValue("secondary", json(r.secondaryTargets().value() == null ? List.of() : r.secondaryTargets().value()));
        }
        // The four that live in metadata, as POST keeps them: a key set when there is something, removed when cleared.
        String meta = "metadata";
        meta = metaKey(meta, p, "aliases", r.aliases());
        meta = metaKey(meta, p, "commonMistakes", r.commonMistakes());
        meta = metaKey(meta, p, "safety", r.safety());
        meta = metaKey(meta, p, "equipmentNeeded", r.equipmentNeeded());
        if (!meta.equals("metadata")) sets.append(", metadata = nullif(").append(meta).append(", '{}'::jsonb)");
        jdbc.update("UPDATE exercise SET " + sets.substring(2) + " WHERE id = :id::uuid", p);
    }

    /** Soft: plans and past logs still resolve its name, and its name is free for a new custom. */
    public void retire(UUID id) {
        jdbc.update("UPDATE exercise SET deleted_at = now() WHERE id = :id::uuid", Map.of("id", id.toString()));
    }

    /* ──────────────────────────────────────────────────────────── internals ── */

    private static void set(StringBuilder sets, MapSqlParameterSource p, String column, Patch<?> field) {
        if (field == null) return;
        String param = column.replace("_", "");
        sets.append(", ").append(column).append(" = :").append(param);
        p.addValue(param, field.value());
    }

    private static MapSqlParameterSource params(UUID trainerId, Filter f) {
        var p = new MapSqlParameterSource("tid", trainerId.toString());
        if (f.q() != null) {
            String like = f.q().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
            p.addValue("q", f.q()).addValue("prefix", like + "%").addValue("contains", "%" + like + "%");
        }
        put(p, "bodyPart", f.bodyPart());
        put(p, "equipment", f.equipment());
        put(p, "equipmentKey", f.equipmentKey());
        put(p, "equipmentCategory", f.equipmentCategory());
        put(p, "level", f.level());
        put(p, "target", f.target());
        put(p, "secondary", f.secondary());
        put(p, "pattern", f.pattern());
        put(p, "logType", f.logType());
        put(p, "category", f.category());
        return p;
    }

    /** A list filter is bound as a lower-cased list; empty means the filter is off. */
    private static void put(MapSqlParameterSource p, String name, List<String> values) {
        if (values != null && !values.isEmpty()) p.addValue(name, values.stream().map(String::toLowerCase).toList());
    }

    private static boolean on(List<String> values) {
        return values != null && !values.isEmpty();
    }

    private static String where(Filter f) {
        var w = new StringBuilder(VISIBLE);
        /* The name, or an alternate name from the library's own list (*flat bench* finds the barbell bench press). */
        if (f.q() != null) w.append(" AND (e.name ILIKE :contains ESCAPE '\\' OR similarity(e.name, :q) > 0.3"
                + " OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(COALESCE(e.metadata->'aliases', '[]'::jsonb)) AS al(v)"
                + " WHERE al.v ILIKE :contains ESCAPE '\\'))");
        if (on(f.bodyPart())) w.append(" AND lower(e.body_part) IN (:bodyPart)");
        if (on(f.target())) w.append(" AND lower(e.target) IN (:target)");
        /* A movement's secondary muscles are a jsonb array of lower-case names. */
        if (on(f.secondary())) w.append(" AND jsonb_exists_any(e.secondary_targets, ARRAY[:secondary]::text[])");
        if (on(f.equipment())) w.append(" AND lower(e.equipment) IN (:equipment)");
        if (on(f.equipmentKey())) w.append(" AND e.equipment_id IN (SELECT q.id FROM equipment q WHERE q.key IN (:equipmentKey))");
        if (on(f.equipmentCategory())) w.append(" AND e.equipment_id IN (SELECT q.id FROM equipment q WHERE q.category IN (:equipmentCategory))");
        if (on(f.pattern())) w.append(" AND lower(e.movement_pattern) IN (:pattern)");
        if (on(f.level())) w.append(" AND lower(e.level) IN (:level)");
        if (on(f.logType())) w.append(" AND COALESCE(e.log_type, 'weight_reps') IN (:logType)");
        if (on(f.category())) w.append(" AND lower(e.metadata->>'category') IN (:category)");
        if (f.custom() != null) w.append(f.custom() ? " AND e.origin = 'trainer'" : " AND e.origin = 'inclineyou'");
        return w.toString();
    }

    /** The step past the last row of the previous page: a keyset, never an OFFSET. */
    private static String keyset(After a, boolean ranked, MapSqlParameterSource p) {
        p.addValue("aName", a.name()).addValue("aId", a.id().toString());
        if (!ranked) return " AND (e.name, e.id) > (:aName, :aId::uuid)";
        p.addValue("aTier", a.tier()).addValue("aSim", new java.math.BigDecimal(a.similarity()));
        return """
                 AND ((CASE WHEN e.name ILIKE :prefix ESCAPE '\\' THEN 1 ELSE 0 END) < :aTier
                   OR ((CASE WHEN e.name ILIKE :prefix ESCAPE '\\' THEN 1 ELSE 0 END) = :aTier AND
                       (round(similarity(e.name, :q)::numeric, 4) < :aSim
                        OR (round(similarity(e.name, :q)::numeric, 4) = :aSim AND (e.name, e.id) > (:aName, :aId::uuid)))))""";
    }

    private static List<String> list(String json) {
        if (json == null) return List.of();
        try {
            return JSON.readValue(json, STRINGS);
        } catch (RuntimeException e) {
            return List.of();
        }
    }

    private static final TypeReference<Map<String, Object>> OBJECT = new TypeReference<>() {};

    /** A list kept in {@code metadata} (aliases, common mistakes, safety, kit needed); empty when absent. */
    private static List<String> metaList(String json, String key) {
        Object v = metaValue(json, key);
        if (!(v instanceof List<?> items)) return List.of();
        return items.stream().filter(java.util.Objects::nonNull).map(Object::toString).toList();
    }

    /** The metadata object as stored; null when there is none, so the field is left off the wire. */
    private static Map<String, Object> metaObject(String json) {
        if (json == null) return null;
        try {
            return JSON.readValue(json, OBJECT);
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static String metaString(String json, String key) {
        Object v = metaValue(json, key);
        return v == null ? null : v.toString();
    }

    private static Object metaValue(String json, String key) {
        if (json == null) return null;
        try {
            return JSON.readValue(json, OBJECT).get(key);
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static String json(List<String> values) {
        return JSON.writeValueAsString(values);
    }
}
