package com.inclineyou.inclineyou_backend.core.trainer;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.util.Map;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;


/**
 * V6 · trainer gender, over HTTP.
 *
 * The regression this guards is the one that made the column: the setup flow's
 * step 1 counts as answered only with a gender, so a PATCH that silently drops
 * the field is a trainer who can never finish setup. Beyond the round trip, two
 * rules: {@code undisclosed} is stored as an answer rather than read as a
 * blank, and an id outside the four is refused with a sentence rather than
 * stored verbatim.
 */
@SpringBootTest
@Transactional
class TrainerGenderTest {

    @Autowired WebApplicationContext context;
    @Autowired NamedParameterJdbcTemplate jdbc;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).build();
        jdbc.update("""
                INSERT INTO app_user (id, phone, role) VALUES (gen_random_uuid(), '+919100000601', 'trainer')
                ON CONFLICT (phone) DO NOTHING
                """, Map.of());
        String appUserId = jdbc.queryForObject(
                "SELECT id::text FROM app_user WHERE phone = '+919100000601'", Map.of(), String.class);
        jdbc.update("""
                INSERT INTO trainer (id, app_user_id, name) VALUES (gen_random_uuid(), :appUserId::uuid, 'G')
                ON CONFLICT (app_user_id) DO NOTHING
                """, Map.of("appUserId", appUserId));
        UUID me = UUID.fromString(jdbc.queryForObject(
                "SELECT id::text FROM trainer WHERE app_user_id = :appUserId::uuid",
                Map.of("appUserId", appUserId), String.class));
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(
                        me.toString(), null, AuthorityUtils.createAuthorityList("ROLE_TRAINER")));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("never asked reads back null")
    void absentByDefault() throws Exception {
        mvc.perform(get("/v1/trainers/me"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.gender").doesNotExist());
    }

    @Test
    @DisplayName("undisclosed is an answer, and null on a later PATCH leaves it alone")
    void undisclosedSticks() throws Exception {
        patchMe("{\"name\":\"Asha\",\"gender\":\"undisclosed\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.gender").value("undisclosed"));
        patchMe("{\"headline\":\"Coach\"}")
                .andExpect(jsonPath("$.gender").value("undisclosed"));
    }

    @Test
    @DisplayName("an empty string clears it")
    void blankClears() throws Exception {
        patchMe("{\"gender\":\"woman\"}").andExpect(jsonPath("$.gender").value("woman"));
        patchMe("{\"gender\":\"\"}").andExpect(jsonPath("$.gender").doesNotExist());
    }

    @Test
    @DisplayName("an unknown id is a typed 400 with a sentence, and stores nothing")
    void unknownRefused() throws Exception {
        patchMe("{\"gender\":\"Prefer not to say\"}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION"))
                .andExpect(jsonPath("$.detail").value(org.hamcrest.Matchers.containsString("undisclosed")));
        mvc.perform(get("/v1/trainers/me")).andExpect(jsonPath("$.gender").doesNotExist());
    }

    @Test
    @DisplayName("V55: the city is stored trimmed and cleared by an empty string; the number stays off the page until switched on")
    void cityAndNumberOnPage() throws Exception {
        mvc.perform(get("/v1/trainers/me")).andExpect(jsonPath("$.city").doesNotExist())
                .andExpect(jsonPath("$.numberOnPage").value(false));
        patchMe("{\"city\":\"  Chennai \",\"numberOnPage\":true}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.city").value("Chennai")).andExpect(jsonPath("$.numberOnPage").value(true));
        patchMe("{\"gender\":\"woman\"}").andExpect(jsonPath("$.city").value("Chennai")).andExpect(jsonPath("$.numberOnPage").value(true));
        patchMe("{\"city\":\"\",\"numberOnPage\":false}")
                .andExpect(jsonPath("$.city").doesNotExist()).andExpect(jsonPath("$.numberOnPage").value(false));
        patchMe("{\"city\":\"" + "x".repeat(81) + "\"}").andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("V56: each certificate's details are checked and stored; a certificate taken off the list takes its details")
    void certificationDetails() throws Exception {
        patchMe("{\"certifications\":[\"k11_cpt\",\"cpr\"],\"certificationDetails\":{\"k11_cpt\":{\"year\":2019,\"number\":\" K11-123 \"},"
                + "\"cpr\":{\"validUntil\":\"2027-06\",\"hidden\":true}},\"studyingFor\":\"NASM CES\",\"studyingExpected\":\"2027-03\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.certificationDetails.k11_cpt.year").value(2019))
                .andExpect(jsonPath("$.certificationDetails.k11_cpt.number").value("K11-123"))
                .andExpect(jsonPath("$.certificationDetails.k11_cpt.hidden").doesNotExist())
                .andExpect(jsonPath("$.certificationDetails.cpr.validUntil").value("2027-06"))
                .andExpect(jsonPath("$.certificationDetails.cpr.hidden").value(true))
                .andExpect(jsonPath("$.studyingFor").value("NASM CES")).andExpect(jsonPath("$.studyingExpected").value("2027-03"));
        patchMe("{\"certifications\":[\"k11_cpt\"]}").andExpect(jsonPath("$.certificationDetails.cpr").doesNotExist())
                .andExpect(jsonPath("$.certificationDetails.k11_cpt.year").value(2019));
        patchMe("{\"certificationDetails\":{\"ace_cpt\":{\"year\":2020}}}").andExpect(status().isBadRequest());
        patchMe("{\"certificationDetails\":{\"k11_cpt\":{\"year\":1900}}}").andExpect(status().isBadRequest());
        patchMe("{\"certificationDetails\":{\"k11_cpt\":{\"validUntil\":\"June 2027\"}}}").andExpect(status().isBadRequest());
        patchMe("{\"studyingFor\":\"\",\"studyingExpected\":\"\"}").andExpect(jsonPath("$.studyingFor").doesNotExist())
                .andExpect(jsonPath("$.studyingExpected").doesNotExist());
    }

    @Test
    @DisplayName("V57: start year sets the band, places are checked and kept in order, the two lists are capped")
    void experienceDetail() throws Exception {
        int y = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).getYear();
        mvc.perform(get("/v1/trainers/me")).andExpect(jsonPath("$.coachingSince").doesNotExist())
                .andExpect(jsonPath("$.coachedPlaces").isEmpty()).andExpect(jsonPath("$.coached.clients").value(0))
                .andExpect(jsonPath("$.coached.firstSessionOn").doesNotExist());
        patchMe("{\"coachingSince\":" + (y - 8) + ",\"showSinceYear\":true,\"clientsBefore\":120,"
                + "\"coachedPlaces\":[{\"place\":\" Iron Temple \",\"role\":\"Personal trainer\",\"from\":" + (y - 3) + ",\"to\":" + (y - 1) + ",\"current\":true},"
                + "{\"place\":\"Independent\",\"from\":" + (y - 8) + ",\"to\":" + (y - 3) + "},{\"place\":\"  \"}],"
                + "\"experienceWith\":[\"beginners\",\"busy_professionals\"],\"highlights\":[\" Coached 40 clients to a pull-up \",\"\"]}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.coachingSince").value(y - 8)).andExpect(jsonPath("$.experienceBand").value("6_10"))
                .andExpect(jsonPath("$.showSinceYear").value(true)).andExpect(jsonPath("$.clientsBefore").value(120))
                .andExpect(jsonPath("$.coachedPlaces.length()").value(2))
                .andExpect(jsonPath("$.coachedPlaces[0].place").value("Iron Temple"))
                .andExpect(jsonPath("$.coachedPlaces[0].current").value(true))
                .andExpect(jsonPath("$.coachedPlaces[0].to").doesNotExist())
                .andExpect(jsonPath("$.coachedPlaces[1].role").doesNotExist())
                .andExpect(jsonPath("$.experienceWith[1]").value("busy_professionals"))
                .andExpect(jsonPath("$.highlights.length()").value(1))
                .andExpect(jsonPath("$.highlights[0]").value("Coached 40 clients to a pull-up"));
        patchMe("{\"coachingSince\":null,\"clientsBefore\":null}").andExpect(jsonPath("$.coachingSince").doesNotExist())
                .andExpect(jsonPath("$.clientsBefore").doesNotExist()).andExpect(jsonPath("$.experienceBand").value("6_10"));
        patchMe("{\"coachingSince\":" + (y + 1) + "}").andExpect(status().isBadRequest());
        patchMe("{\"experienceWith\":[\"teenagers\"]}").andExpect(status().isBadRequest());
        patchMe("{\"experienceWith\":[\"beginners\",\"women\",\"athletes\",\"over_50s\",\"natal\"]}").andExpect(status().isBadRequest());
        patchMe("{\"highlights\":[\"a\",\"b\",\"c\",\"d\"]}").andExpect(status().isBadRequest());
        patchMe("{\"coachedPlaces\":[{\"place\":\"X\",\"from\":" + (y - 1) + ",\"to\":" + (y - 3) + "}]}").andExpect(status().isBadRequest());
        patchMe("{\"clientsBefore\":-1}").andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("V58: a line per speciality, checked against the list; a speciality taken off takes its line")
    void specialityNotes() throws Exception {
        mvc.perform(get("/v1/trainers/me")).andExpect(jsonPath("$.specialityNotes").isEmpty());
        patchMe("{\"specialities\":[\"strength\",\"weight_loss\"],\"specialityNotes\":{\"strength\":\" Barbell basics, 3 days a week \",\"weight_loss\":\" \"}}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.specialityNotes.strength").value("Barbell basics, 3 days a week"))
                .andExpect(jsonPath("$.specialityNotes.weight_loss").doesNotExist());
        patchMe("{\"specialities\":[\"weight_loss\"]}").andExpect(jsonPath("$.specialityNotes.strength").doesNotExist());
        patchMe("{\"specialityNotes\":{\"yoga\":\"Hatha\"}}").andExpect(status().isBadRequest());
        patchMe("{\"specialityNotes\":{\"weight_loss\":\"" + "x".repeat(101) + "\"}}").andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("V59: a level per language, one of three, checked against the list; a language taken off takes its level")
    void languageLevels() throws Exception {
        mvc.perform(get("/v1/trainers/me")).andExpect(jsonPath("$.languageLevels").isEmpty());
        patchMe("{\"languages\":[\"ta\",\"en\",\"hi\"],\"languageLevels\":{\"ta\":\"fluent\",\"hi\":\"basic\"}}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.languageLevels.hi").value("basic"))
                .andExpect(jsonPath("$.languageLevels.en").doesNotExist());
        patchMe("{\"languages\":[\"ta\",\"en\"]}").andExpect(jsonPath("$.languageLevels.hi").doesNotExist())
                .andExpect(jsonPath("$.languageLevels.ta").value("fluent"));
        patchMe("{\"languageLevels\":{\"te\":\"basic\"}}").andExpect(status().isBadRequest());
        patchMe("{\"languageLevels\":{\"en\":\"native\"}}").andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("V60: the online platform is one of three, \"\" clears it; anywhere is a switch; both survive online being switched off")
    void onlineCoaching() throws Exception {
        mvc.perform(get("/v1/trainers/me")).andExpect(jsonPath("$.onlinePlatform").doesNotExist())
                .andExpect(jsonPath("$.onlineAnywhere").value(false));
        patchMe("{\"trainingModes\":[\"online\"],\"onlinePlatform\":\"zoom\",\"onlineAnywhere\":true}")
                .andExpect(status().isOk()).andExpect(jsonPath("$.onlinePlatform").value("zoom"))
                .andExpect(jsonPath("$.onlineAnywhere").value(true));
        patchMe("{\"trainingModes\":[\"home_visit\"]}").andExpect(jsonPath("$.onlinePlatform").value("zoom"));
        patchMe("{\"onlinePlatform\":\"\"}").andExpect(jsonPath("$.onlinePlatform").doesNotExist());
        patchMe("{\"onlinePlatform\":\"skype\"}").andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("V61: a Google listing kept as pasted, a website given https://, a Facebook page made canonical; a post or another host refused")
    void moreSocialLinks() throws Exception {
        patchMe("{\"googleReviewsUrl\":\"https://maps.app.goo.gl/AbC123\",\"websiteUrl\":\"arun.fit\",\"facebookUrl\":\"https://m.facebook.com/arun.fitness/?ref=share\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.googleReviewsUrl").value("https://maps.app.goo.gl/AbC123"))
                .andExpect(jsonPath("$.websiteUrl").value("https://arun.fit"))
                .andExpect(jsonPath("$.facebookUrl").value("https://www.facebook.com/arun.fitness"));
        patchMe("{\"facebookUrl\":\"@arun.fitness\"}").andExpect(jsonPath("$.facebookUrl").value("https://www.facebook.com/arun.fitness"));
        patchMe("{\"facebookUrl\":\"https://www.facebook.com/profile.php?id=100012345678\"}")
                .andExpect(jsonPath("$.facebookUrl").value("https://www.facebook.com/profile.php?id=100012345678"));
        patchMe("{\"facebookUrl\":\"https://www.facebook.com/posts/123\"}").andExpect(status().isBadRequest());
        patchMe("{\"googleReviewsUrl\":\"https://evilgoogle.com/maps\"}").andExpect(status().isBadRequest());
        patchMe("{\"websiteUrl\":\"not a site\"}").andExpect(status().isBadRequest());
        patchMe("{\"googleReviewsUrl\":\"\",\"websiteUrl\":\"\",\"facebookUrl\":\"\"}")
                .andExpect(jsonPath("$.googleReviewsUrl").doesNotExist()).andExpect(jsonPath("$.websiteUrl").doesNotExist())
                .andExpect(jsonPath("$.facebookUrl").doesNotExist());
    }

    private org.springframework.test.web.servlet.ResultActions patchMe(String body) throws Exception {
        return mvc.perform(patch("/v1/trainers/me")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }
}
