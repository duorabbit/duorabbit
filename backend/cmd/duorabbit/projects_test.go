package main

import (
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
	"testing/synctest"
	"time"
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

func TestErasedProjectIsGoneAndTheOthersStay(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	var ids []string
	for range 3 {
		id := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
		wantNoContent(t, call(t, "PUT", p.url+"/api/projects/"+id+"/picture", png+id, session))
		ids = append(ids, id)
	}
	erased := p.url + "/api/projects/" + ids[1]
	wantNoContent(t, call(t, "POST", erased+"/erase", "", session))
	waiting := p.url + "/api/projects/" + deletedProject(t, p.url, session).id
	wantNoContent(t, call(t, "POST", waiting+"/erase", "", session))
	wantReply(t, call(t, "POST", waiting+"/restore", "", session), http.StatusNotFound, unknownProject)

	wantReply(t, call(t, "GET", erased, "", session), http.StatusNotFound, unknownProject)
	wantReply(t, call(t, "GET", erased+"/picture", "", session), http.StatusNotFound, unknownProject)
	wantReply(t, call(t, "POST", erased+"/erase", "", session), http.StatusNotFound, unknownProject)
	others := "[" + withPicture(aShop().json(ids[0])) + "," + withPicture(aShop().json(ids[2])) + "]"
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, others)
	for _, id := range []string{ids[0], ids[2]} {
		wantPicture(t, call(t, "GET", p.url+"/api/projects/"+id+"/picture", "", session), png+id, "image/png")
	}
}

func TestErasedProjectLeavesNothingInTheFiles(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	shop := func(descriptionLen int) testProject {
		project := aShop()
		project.description = `"` + strings.Repeat("a", descriptionLen) + `"`
		return project
	}
	// When rows grow, SQLite moves others to another page and can leave copies of them in the old one. With these
	// lengths it leaves a copy of the erased project every time.
	var ids []string
	for i := range 25 {
		ids = append(ids, idOf(t, call(t, "POST", p.url+"/api/projects", shop(i%2*480).json(""), session)))
	}
	id, neighbour := ids[4], ids[2]
	address := p.url + "/api/projects/" + id
	texts := []string{id}
	for _, version := range []string{"old", "new"} {
		changed := testProject{
			name: `"` + version + ` name"`, description: `"` + strings.Repeat(version+" text ", 55) + `"`,
			timeZone: `"UTC"`, domains: `["` + version + `.example.com"]`,
		}
		call(t, "PUT", address, changed.json(""), session)
		wantNoContent(t, call(t, "PUT", address+"/picture", png+strings.Repeat(version+" picture", 10_000), session))
		texts = append(texts, version+" name", version+" text", version+".example.com", version+" picture")
	}
	call(t, "PUT", p.url+"/api/projects/"+neighbour, shop(500).json(""), session)

	for _, text := range texts {
		if len(filesWith(t, dir, text)) == 0 {
			t.Errorf("before the project is erased no file has %q", text)
		}
	}
	wantNoContent(t, call(t, "POST", address+"/erase", "", session))
	for _, text := range texts {
		if files := filesWith(t, dir, text); len(files) != 0 {
			t.Errorf("after the project is erased %q is in %v", text, files)
		}
	}
}

// It takes 5 seconds, the time that an erase waits for whoever reads the journal.
func TestEraseSucceedsWhileSomeoneReadsTheJournal(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	first := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	second := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	db, err := sql.Open("sqlite", filepath.Join(dir, "duorabbit.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	reading, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var projects int
	if err = reading.QueryRowContext(t.Context(), "SELECT count(*) FROM projects").Scan(&projects); err != nil {
		t.Fatal(err)
	}

	wantNoContent(t, call(t, "POST", p.url+"/api/projects/"+first+"/erase", "", session))
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, "["+aShop().json(second)+"]")
	if len(filesWith(t, dir, first)) == 0 {
		t.Error("the journal is empty, so nobody was reading it")
	}
	if err = errors.Join(reading.Rollback(), db.Close()); err != nil {
		t.Fatal(err)
	}
	wantNoContent(t, call(t, "POST", p.url+"/api/projects/"+second+"/erase", "", session))
	if files := filesWith(t, dir, first); len(files) != 0 {
		t.Errorf("after the next erase the first project is still in %v", files)
	}
}

func TestEraseGoesOnWithoutItsClient(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		dir := t.TempDir()
		data, err := openStorage(t.Context(), dir)
		if err != nil {
			t.Fatal(err)
		}
		listener := memoryListener{conns: make(chan net.Conn), closed: make(chan struct{})}
		stop, stopped := startWithTestRoute(t, listener, slog.New(slog.DiscardHandler), data, http.NotFound)
		client := &http.Client{Transport: &http.Transport{DialContext: listener.dial, DisableKeepAlives: true}}
		session := sessionOf(callWith(t, client, "POST", "http://duorabbit/api/setup", setupFor, nil))
		id := idOf(t, callWith(t, client, "POST", "http://duorabbit/api/projects", aShop().json(""), session))

		blocking, err := data.sqlite.BeginTx(t.Context(), nil)
		if err != nil {
			t.Fatal(err)
		}
		conn, err := listener.dial(t.Context(), "", "")
		if err != nil {
			t.Fatal(err)
		}
		_, err = fmt.Fprintf(conn, "POST /api/projects/%s/erase HTTP/1.1\r\nHost: duorabbit\r\nCookie: %s\r\n\r\n",
			id, session.Get("Cookie"))
		synctest.Wait() // until the erase waits for the transaction
		if err = errors.Join(err, conn.Close()); err != nil {
			t.Error(err)
		}
		synctest.Wait() // until the server knows that the client is gone
		if err = blocking.Rollback(); err != nil {
			t.Error(err)
		}
		time.Sleep(time.Second) // the erase tries again after 100 ms at most

		if files := filesWith(t, dir, id); len(files) != 0 {
			t.Errorf("the project of the client that left is still in %v", files)
		}
		stop()
		if err = <-stopped; err != nil {
			t.Error(err)
		}
	})
}

// Whoever erases a project must not believe that it is off the disk when it is not.
func TestEraseThatCannotBeFinishedFails(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	large := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	wantNoContent(t, call(t, "PUT", p.url+"/api/projects/"+large+"/picture", sized(png, maxPicture), session))
	project := p.url + "/api/projects/" + idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	// VACUUM does not copy a file that has lost its end. Here that is most of the large picture.
	changeSQLite(t, dir, "PRAGMA wal_checkpoint(TRUNCATE)")
	if err := os.Truncate(filepath.Join(dir, "duorabbit.sqlite"), maxPicture/2); err != nil {
		t.Fatal(err)
	}

	failed := call(t, "POST", project+"/erase", "", session)
	wantReply(t, failed, http.StatusInternalServerError, `{"code":"internal_error"}`)
	wantReply(t, call(t, "GET", project, "", session), http.StatusNotFound, unknownProject)
	wantAll(t, p.stop(), `level=ERROR msg="request failed"`, "*sqlite.Error")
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
		wantReply(t, call(t, "DELETE", url, "", session), http.StatusNotFound, unknownProject)
		wantReply(t, call(t, "POST", url+"/restore", "", session), http.StatusNotFound, unknownProject)
		wantReply(t, call(t, "POST", url+"/erase", "", session), http.StatusNotFound, unknownProject)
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
	waiting := deletedProject(t, p.url, session)
	all := "[" + aShop().json(id) + "," + waiting.body + "]"
	other := strings.Replace(aShop().json(id), "Shop", "Other", 1)
	for _, header := range []http.Header{nil, {"Cookie": {"__Host-session=" + strings.Repeat("a", 43)}}} {
		for _, operation := range []struct{ method, path, body string }{
			{"GET", "/api/projects", ""},
			{"POST", "/api/projects", other},
			{"GET", "/api/projects/" + id, ""},
			{"PUT", "/api/projects/" + id, other},
			{"DELETE", "/api/projects/" + id, ""},
			{"POST", "/api/projects/" + waiting.id + "/restore", ""},
			{"POST", "/api/projects/" + id + "/erase", ""},
			{"GET", "/api/projects/" + id + "/picture", ""},
			{"DELETE", "/api/projects/" + id + "/picture", ""},
		} {
			refused := call(t, operation.method, p.url+operation.path, operation.body, header)
			wantReply(t, refused, http.StatusUnauthorized, unauthenticated)
		}
	}
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, all)
}

func TestPageOfAnotherOriginCannotChangeProjects(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := idOf(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), session))
	waiting := deletedProject(t, p.url, session)
	all := "[" + aShop().json(id) + "," + waiting.body + "]"
	other := strings.Replace(aShop().json(id), "Shop", "Other", 1)
	for _, header := range []http.Header{{"Sec-Fetch-Site": {"cross-site"}}, {"Origin": {"https://other.example.com"}}} {
		maps.Copy(header, session)
		for _, operation := range []struct{ method, path string }{
			{"POST", "/api/projects"},
			{"PUT", "/api/projects/" + id},
			{"DELETE", "/api/projects/" + id},
			{"POST", "/api/projects/" + waiting.id + "/restore"},
			{"POST", "/api/projects/" + id + "/erase"},
		} {
			refused := call(t, operation.method, p.url+operation.path, other, header)
			wantReply(t, refused, http.StatusForbidden, `{"code":"cross_origin"}`)
		}
	}
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, all)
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
