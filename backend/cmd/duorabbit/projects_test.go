package main

import (
	"fmt"
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
)

const unknownProject = `{"code":"project_not_found"}`

func TestNewServerHasNoProjects(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, `[]`)
}

func TestNewProjectKeepsItsSettings(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	var list []string
	for sent, kept := range map[string]testProject{
		`{"name":"Крамниця","description":"Two\nlines","time_zone":"Europe/Kyiv","allowed_domains":["example.com"]}`: {
			name: `"Крамниця"`, description: `"Two\nlines"`, timeZone: `"Europe/Kyiv"`, domains: `["example.com"]`,
		},
		`{"name":"Shop","time_zone":"UTC"}`: aShop(),
	} {
		created := call(t, "POST", p.url+"/api/projects", sent, session)
		id := idOf(t, created)
		wantReply(t, created, http.StatusCreated, kept.json(id))
		wantReply(t, call(t, "GET", p.url+"/api/projects/"+id, "", session), http.StatusOK, kept.json(id))
		list = append(list, kept.json(id))
	}
	all := "[" + strings.Join(list, ",") + "]"
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, all)
}

func TestProjectsStayInTheOrderOfTheirCreation(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	var ids, list []string
	for i := range 20 {
		shop := aShop()
		shop.name = fmt.Sprintf(`"Shop %d"`, max(1, 19-i)) // the last two have the same name
		created := call(t, "POST", p.url+"/api/projects", shop.json(""), session)
		id := idOf(t, created)
		wantReply(t, created, http.StatusCreated, shop.json(id))
		if slices.Contains(ids, id) {
			t.Errorf("two projects have the identifier %s", id)
		}
		ids = append(ids, id)
		list = append(list, shop.json(id))
	}
	all := "[" + strings.Join(list, ",") + "]"
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, all)

	p.stop()
	p = startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, all)
}

func TestNameOfAProject(t *testing.T) {
	t.Parallel()
	create := startForProjects(t)
	shop := aShop()
	for sent, kept := range map[string]string{
		`"  Our shop  "`:                         `"Our shop"`,
		`"` + strings.Repeat("ї", 100) + `"`:     `"` + strings.Repeat("ї", 100) + `"`,
		`"  ` + strings.Repeat("ї", 100) + `  "`: `"` + strings.Repeat("ї", 100) + `"`,
	} {
		shop.name = sent
		created := create(shop.json(""))
		shop.name = kept
		wantReply(t, created, http.StatusCreated, shop.json(idOf(t, created)))
	}
	for _, refused := range []string{
		`""`, `"   "`, `"` + strings.Repeat("ї", 101) + `"`, `"Our\nshop"`, `"Our shop\n"`, `"Our\u0000shop"`,
	} {
		shop.name = refused
		wantReply(t, create(shop.json("")), http.StatusBadRequest, `{"code":"invalid_name"}`)
	}
}

func TestDescriptionOfAProject(t *testing.T) {
	t.Parallel()
	create := startForProjects(t)
	shop := aShop()
	for sent, kept := range map[string]string{
		`"  Sells\tshoes\nand bags\n"`:            `"Sells\tshoes\nand bags"`,
		`"One\r\ntwo\r\n\r\nthree"`:               `"One\ntwo\n\nthree"`,
		`"` + strings.Repeat("ї", 500) + `"`:      `"` + strings.Repeat("ї", 500) + `"`,
		`"  ` + strings.Repeat("ї", 500) + `  "`:  `"` + strings.Repeat("ї", 500) + `"`,
		`"a` + strings.Repeat(`\r\n`, 498) + `b"`: `"a` + strings.Repeat(`\n`, 498) + `b"`,
	} {
		shop.description = sent
		created := create(shop.json(""))
		shop.description = kept
		wantReply(t, created, http.StatusCreated, shop.json(idOf(t, created)))
	}
	for _, refused := range []string{
		`"` + strings.Repeat("ї", 501) + `"`, `"One\rtwo"`, `"One\r"`, `"One\r\r\ntwo"`, `"One\u0000two"`,
	} {
		shop.description = refused
		wantReply(t, create(shop.json("")), http.StatusBadRequest, `{"code":"invalid_description"}`)
	}
}

func TestTimeZoneOfAProject(t *testing.T) {
	t.Parallel()
	create := startForProjects(t)
	for _, zone := range []string{"Europe/Kyiv", "UTC", "America/Argentina/Buenos_Aires", "Etc/GMT+5", "America/Port-au-Prince"} {
		shop := aShop()
		shop.timeZone = fmt.Sprintf("%q", zone)
		created := create(fmt.Sprintf(`{"time_zone":%q,"name":"Shop"}`, zone))
		wantReply(t, created, http.StatusCreated, shop.json(idOf(t, created)))
	}
	for _, zone := range []string{
		"", "Local", "+02:00", "Europe/Lviv", "Europe//Kyiv", "right/Europe/Kyiv", "europe/kyiv", "posixrules",
		" Europe/Kyiv", "Europe/Kyiv/", "Europe", "../zoneinfo/UTC",
	} {
		refused := create(fmt.Sprintf(`{"time_zone":%q,"name":"Shop"}`, zone))
		wantReply(t, refused, http.StatusBadRequest, `{"code":"invalid_time_zone"}`)
	}
}

func TestAllowedDomainsOfAProject(t *testing.T) {
	t.Parallel()
	create := startForProjects(t)
	label63 := strings.Repeat("a", 63)
	domain253 := strings.Repeat(label63+".", 3) + strings.Repeat("a", 61)
	shop := aShop()
	for sent, kept := range map[string]string{
		`[" Example.COM ","shop.example.com","example.com"]`:                         `["example.com","shop.example.com"]`,
		`["localhost","127.0.0.1","xn--e1afmkfd.example.com","a-b.example.com","a"]`: `["localhost","127.0.0.1","xn--e1afmkfd.example.com","a-b.example.com","a"]`,
		`["` + label63 + `.example.com"]`:                                            `["` + label63 + `.example.com"]`,
		`["` + domain253 + `"]`:                                                      `["` + domain253 + `"]`,
		domains(20):                                                                  domains(20),
		strings.Replace(domains(20), `]`, `,"1.EXAMPLE.com"]`, 1):                    domains(20),
		`null`: `[]`,
	} {
		shop.domains = sent
		created := create(shop.json(""))
		shop.domains = kept
		wantReply(t, created, http.StatusCreated, shop.json(idOf(t, created)))
	}
	for _, domain := range []string{
		"https://example.com", "example.com:443", "example.com/", "example.com.", ".example.com", "example..com",
		"*.example.com", "-a.example.com", "a-.example.com", "приклад.example.com", "", " ", "shop example.com",
		"a_b.example.com", "[::1]", label63 + "a.example.com", domain253 + "a",
	} {
		shop.domains = fmt.Sprintf(`["example.com",%q]`, domain)
		wantReply(t, create(shop.json("")), http.StatusBadRequest, `{"code":"invalid_domain"}`)
	}
	shop.domains = domains(21)
	wantReply(t, create(shop.json("")), http.StatusBadRequest, `{"code":"too_many_domains"}`)
}

// domains is a list of n different ones.
func domains(n int) string {
	list := make([]string, n)
	for i := range list {
		list[i] = fmt.Sprintf(`"%d.example.com"`, i)
	}
	return "[" + strings.Join(list, ",") + "]"
}

func TestFirstBadSettingIsReported(t *testing.T) {
	t.Parallel()
	create := startForProjects(t)
	bad := testProject{name: `""`, description: `"\r"`, timeZone: `""`, domains: strings.Replace(domains(21), "]", `,""]`, 1)}
	for _, test := range []struct {
		code string
		fix  func()
	}{
		{"invalid_name", func() { bad.name = `"Shop"` }},
		{"invalid_description", func() { bad.description = `""` }},
		{"invalid_time_zone", func() { bad.timeZone = `"UTC"` }},
		{"invalid_domain", func() { bad.domains = domains(21) }},
		{"too_many_domains", func() { bad.domains = domains(20) }},
	} {
		wantReply(t, create(bad.json("")), http.StatusBadRequest, fmt.Sprintf(`{"code":%q}`, test.code))
		test.fix()
	}
	created := create(bad.json(""))
	wantReply(t, created, http.StatusCreated, bad.json(idOf(t, created)))
}

func TestChangeReplacesAllSettingsOfOneProject(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	other := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	id := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	change := func(settings string) reply {
		return call(t, "PUT", p.url+"/api/projects/"+id, settings, session)
	}
	want := func(project testProject) {
		t.Helper()
		list := "[" + aShop().json(other) + "," + project.json(id) + "]"
		wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, list)
	}

	changed := testProject{
		name: `"Our shop"`, description: `"Shoes"`, timeZone: `"Europe/Kyiv"`, domains: `["example.com"]`,
	}
	wantReply(t, change(changed.json(other)), http.StatusOK, changed.json(id))
	want(changed)
	wantReply(t, change(`{"description":"Bags","time_zone":"UTC"}`), http.StatusBadRequest, `{"code":"invalid_name"}`)
	want(changed)
	wantReply(t, change(`{"name":" Shop ","time_zone":"UTC"}`), http.StatusOK, aShop().json(id))
	want(aShop())
}

func TestUnknownProjectIsNotFound(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	for _, unknown := range []string{strings.Repeat("a", 12), strings.ToUpper(id), "%25", "1"} {
		url := p.url + "/api/projects/" + unknown
		wantReply(t, call(t, "GET", url, "", session), http.StatusNotFound, unknownProject)
		wantReply(t, call(t, "PUT", url, aShop().json(id), session), http.StatusNotFound, unknownProject)
		wantReply(t, call(t, "PUT", url, `{}`, session), http.StatusBadRequest, `{"code":"invalid_name"}`)
		wantReply(t, call(t, "GET", url+"/picture", "", session), http.StatusNotFound, unknownProject)
		wantReply(t, call(t, "PUT", url+"/picture", png, session), http.StatusNotFound, unknownProject)
		wantReply(t, call(t, "PUT", url+"/picture", "", session), http.StatusBadRequest, `{"code":"invalid_picture"}`)
		wantReply(t, call(t, "DELETE", url+"/picture", "", session), http.StatusNotFound, unknownProject)
	}
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, "["+aShop().json(id)+"]")
}

func TestProjectsNeedALiveSession(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	other := strings.Replace(aShop().json(id), "Shop", "Other", 1)
	for _, header := range []http.Header{nil, {"Cookie": {"__Host-session=" + strings.Repeat("a", 43)}}} {
		for _, operation := range []struct{ method, path, body string }{
			{"GET", "/api/projects", ""},
			{"POST", "/api/projects", other},
			{"GET", "/api/projects/" + id, ""},
			{"PUT", "/api/projects/" + id, other},
			{"GET", "/api/projects/" + id + "/picture", ""},
			{"DELETE", "/api/projects/" + id + "/picture", ""},
		} {
			refused := call(t, operation.method, p.url+operation.path, operation.body, header)
			wantReply(t, refused, http.StatusUnauthorized, unauthenticated)
		}
	}
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, "["+aShop().json(id)+"]")
}

func TestPageOfAnotherOriginCannotChangeProjects(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	other := strings.Replace(aShop().json(id), "Shop", "Other", 1)
	for _, header := range []http.Header{{"Sec-Fetch-Site": {"cross-site"}}, {"Origin": {"https://other.example.com"}}} {
		maps.Copy(header, session)
		for method, path := range map[string]string{"POST": "/api/projects", "PUT": "/api/projects/" + id} {
			wantReply(t, call(t, method, p.url+path, other, header), http.StatusForbidden, `{"code":"cross_origin"}`)
		}
	}
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, "["+aShop().json(id)+"]")
}

// testProject has its settings as JSON.
type testProject struct{ name, description, timeZone, domains string }

// aShop has nothing but a name and a time zone.
func aShop() testProject {
	return testProject{name: `"Shop"`, description: `""`, timeZone: `"UTC"`, domains: `[]`}
}

// json is a project without a picture as the server writes it. In a request the server ignores what is not a setting.
func (p testProject) json(id string) string {
	return fmt.Sprintf(`{"allowed_domains":%s,"description":%s,"has_picture":false,"id":%q,"name":%s,"time_zone":%s}`,
		p.domains, p.description, id, p.name, p.timeZone)
}

// startForProjects runs the program and returns what creates a project there.
func startForProjects(t *testing.T) (create func(settings string) reply) {
	t.Helper()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	return func(settings string) reply {
		t.Helper()
		return call(t, "POST", p.url+"/api/projects", settings, session)
	}
}

func idOf(t *testing.T, created reply) string {
	t.Helper()
	found := regexp.MustCompile(`"id":"([a-z2-7]{12})"`).FindStringSubmatch(created.body)
	if found == nil {
		t.Fatalf("%s = %d %s, want a project with an identifier", created.request, created.status, created.body)
	}
	return found[1]
}
