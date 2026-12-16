# 墨织 InkWeave · 端到端冒烟测试
# 用法：powershell -ExecutionPolicy Bypass -File .\tests\smoke.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http

$Base = if ($env:INKWEAVE_URL) { $env:INKWEAVE_URL } else { 'http://127.0.0.1:8765' }
$script:Pass = 0
$script:Fail = 0

function Check($name, $cond, $detail = '') {
    if ($cond) { $script:Pass++; Write-Host ("  [PASS] " + $name + $(if ($detail) { "  ($detail)" } else { '' })) -ForegroundColor Green }
    else { $script:Fail++; Write-Host ("  [FAIL] " + $name + "  " + $detail) -ForegroundColor Red }
}

$client = [System.Net.Http.HttpClient]::new()
$client.Timeout = [TimeSpan]::FromSeconds(120)

function Call($method, $path, $body) {
    $req = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::new($method), ($Base + $path))
    if ($null -ne $body) {
        $json = $body | ConvertTo-Json -Depth 10 -Compress
        $req.Content = [System.Net.Http.StringContent]::new($json, [Text.Encoding]::UTF8, 'application/json')
    }
    $resp = $client.SendAsync($req).Result
    $text = $resp.Content.ReadAsStringAsync().Result
    return [pscustomobject]@{ Status = [int]$resp.StatusCode; Text = $text; Json = $(if ($text) { try { $text | ConvertFrom-Json } catch { $null } } else { $null }) }
}

function Stream-AI($body) {
    $req = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Post, ($Base + '/api/ai/stream'))
    $req.Content = [System.Net.Http.StringContent]::new(($body | ConvertTo-Json -Depth 10 -Compress), [Text.Encoding]::UTF8, 'application/json')
    $resp = $client.SendAsync($req, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead).Result
    $stream = $resp.Content.ReadAsStreamAsync().Result
    $reader = [System.IO.StreamReader]::new($stream, [Text.Encoding]::UTF8)
    $raw = $reader.ReadToEnd()
    $deltas = ($raw -split "`n`n" | Where-Object { $_ -match '"type":\s*"delta"' }).Count
    $errors = @($raw -split "`n`n" | Where-Object { $_ -match '"type":\s*"error"' })
    $meta = ($raw -split "`n`n" | Where-Object { $_ -match '"type":\s*"meta"' } | Select-Object -First 1)
    return [pscustomobject]@{ Status = [int]$resp.StatusCode; Raw = $raw; Deltas = $deltas; Errors = $errors; Meta = $meta }
}

Write-Host "`n== 墨织 InkWeave smoke test ==" -ForegroundColor Cyan
Write-Host "base: $Base"

Write-Host "`n[1] 基础接口"
$h = Call GET '/api/health' $null
Check 'health 200' ($h.Status -eq 200)
Check 'health ok' ($h.Json.ok -eq $true)
$plist = Call GET '/api/projects' $null
Check 'projects 200' ($plist.Status -eq 200)
Check 'seed project exists' ($plist.Json.projects.Count -ge 1) ("count=" + $plist.Json.projects.Count)
$seed = $plist.Json.projects | Where-Object { $_.title -eq '长夜燃灯' } | Select-Object -First 1
if (-not $seed) { $seed = $plist.Json.projects[0] }
$pid0 = $seed.id
$b = Call GET ("/api/projects/" + $pid0) $null
Check 'bundle has chapters' ($b.Json.chapters.Count -ge 1)
Check 'bundle has characters' ($b.Json.characters.Count -ge 1)
Check 'bundle has lore' ($b.Json.lore.Count -ge 1)
Check 'demo=true without key' ($b.Json.demo -eq $true)

Write-Host "`n[2] 上下文装配"
$prevBody = @{ projectId = $pid0; chapterId = $b.Json.chapters[1].id; mode = 'continue' }
$pv = Call POST '/api/ai/preview' $prevBody
Check 'preview 200' ($pv.Status -eq 200)
Check 'preview has messages' ($pv.Json.messages.Count -eq 2)
Check 'preview within budget' ($pv.Json.stats.chars -le $pv.Json.stats.budget) ("chars=" + $pv.Json.stats.chars)
Check 'lore triggered' (@($pv.Json.stats.lore).Count -ge 1)
Check 'no double punctuation' (-not ($pv.Json.messages[1].content -match '。；'))

Write-Host "`n[3] 演示模式流式生成"
foreach ($mode in @('continue', 'chapter', 'summary', 'outline', 'consistency', 'polish', 'title')) {
    $body = @{ projectId = $pid0; chapterId = $b.Json.chapters[1].id; mode = $mode; targetChars = 400; selection = '沈砚没有回头。' }
    $r = Stream-AI $body
    Check ("mode=" + $mode + " streams") (($r.Status -eq 200) -and ($r.Deltas -gt 0)) ("deltas=" + $r.Deltas)
    Check ("mode=" + $mode + " no error") ($r.Errors.Count -eq 0)
}

Write-Host "`n[4] 版本历史"
$vcid = $b.Json.chapters[0].id
$origLen = $b.Json.chapters[0].content.Length
$snap = Call POST ("/api/chapters/" + $vcid + "/versions") @{ note = '冒烟快照' }
Check 'snapshot 200' ($snap.Status -eq 200)
Check 'snapshot words > 0' ($snap.Json.version.words -gt 0)
$vlist = Call GET ("/api/chapters/" + $vcid + "/versions") $null
Check 'version list 200' ($vlist.Status -eq 200)
Check 'version list non-empty' ($vlist.Json.versions.Count -ge 1)
Call PATCH ("/api/items/chapters/" + $vcid) @{ content = '临时内容，即将恢复。' } | Out-Null
$restore = Call POST ("/api/chapters/" + $vcid + "/versions/" + $snap.Json.version.id + "/restore") @{}
Check 'restore 200' ($restore.Status -eq 200)
Check 'content restored' ($restore.Json.chapter.content.Length -eq $origLen) ("len=" + $restore.Json.chapter.content.Length)
Check 'restore creates backup' ($restore.Json.versions.Count -ge 2)
foreach ($v in $restore.Json.versions) {
    if ($v.note -in @('冒烟快照', '恢复前自动备份')) { Call DELETE ("/api/chapters/" + $vcid + "/versions/" + $v.id) $null | Out-Null }
}
$tempCh = Call POST '/api/items' @{ collection = 'chapters'; projectId = $pid0; data = @{ title = '级联删除测试章' } }
$tempCid = $tempCh.Json.item.id
Call POST ("/api/chapters/" + $tempCid + "/versions") @{ note = '待级联' } | Out-Null
Call DELETE ("/api/items/chapters/" + $tempCid) $null | Out-Null
$goneVersions = Call GET ("/api/chapters/" + $tempCid + "/versions") $null
Check 'chapter delete cascades versions' ($goneVersions.Status -eq 404)

Write-Host "`n[5] 卷回顾与卷二上下文"
$volName = $b.Json.chapters[0].volume
$volItem = Call POST '/api/items' @{ collection = 'volumes'; projectId = $pid0; data = @{ volume = $volName; summary = '冒烟卷回顾：主线推进，伏笔待收。' } }
Check 'create volume review' ($volItem.Status -eq 200)
$ch2 = Call POST '/api/items' @{ collection = 'chapters'; projectId = $pid0; data = @{ title = '卷二冒烟章'; volume = '卷二 · 冒烟'; content = '卷二开篇。' } }
$pv2 = Call POST '/api/ai/preview' @{ projectId = $pid0; chapterId = $ch2.Json.item.id; mode = 'continue' }
Check 'prev volume included' ($pv2.Json.messages[1].content -match '前卷回顾')
Check 'prev volume text present' ($pv2.Json.messages[1].content -match '冒烟卷回顾')
$vstream = Stream-AI @{ projectId = $pid0; chapterId = $b.Json.chapters[0].id; mode = 'volume'; targetChars = 300 }
Check 'volume mode streams' ($vstream.Deltas -gt 0)
Check 'volume mode no error' ($vstream.Errors.Count -eq 0)
$volCheck = Call GET ("/api/projects/" + $pid0) $null
Check 'bundle includes volumes' (@($volCheck.Json.volumes).Count -ge 1)
Call DELETE ("/api/items/chapters/" + $ch2.Json.item.id) $null | Out-Null
Call DELETE ("/api/items/volumes/" + $volItem.Json.item.id) $null | Out-Null
Write-Host "`n[6] 写作统计与伏笔关联"
$projNow = Call GET ("/api/projects/" + $pid0) $null
$hist = @($projNow.Json.project.history)
Check 'history exists' ($hist.Count -ge 1)
Check 'history total matches stats' ($hist[-1].words -eq $projNow.Json.stats.words) ("hist=" + $hist[-1].words + " stats=" + $projNow.Json.stats.words)
$fch = Call POST '/api/items' @{ collection = 'foreshadows'; projectId = $pid0; data = @{ title = '冒烟关联伏笔'; status = 'planned'; setupChapterId = $b.Json.chapters[0].id; payoffChapterId = $b.Json.chapters[2].id } }
Check 'create linked foreshadow' ($fch.Status -eq 200)
Check 'setup chapter link saved' ($fch.Json.item.setupChapterId -eq $b.Json.chapters[0].id)
Check 'payoff chapter link saved' ($fch.Json.item.payoffChapterId -eq $b.Json.chapters[2].id)
$fch2 = Call PATCH ("/api/items/foreshadows/" + $fch.Json.item.id) @{ status = 'paid' }
Check 'foreshadow status update' ($fch2.Json.item.status -eq 'paid')
Call DELETE ("/api/items/foreshadows/" + $fch.Json.item.id) $null | Out-Null
$relA = Call POST '/api/items' @{ collection = 'characters'; projectId = $pid0; data = @{ name = '关系测试A' } }
$relB = Call POST '/api/items' @{ collection = 'characters'; projectId = $pid0; data = @{ name = '关系测试B' } }
$relPatch = Call PATCH ("/api/items/characters/" + $relA.Json.item.id) @{ relations = @(@{ targetId = $relB.Json.item.id; type = '盟友'; strength = 4; note = '冒烟关系' }) }
Check 'save character relations' ($relPatch.Status -eq 200)
Check 'relations count 1' (@($relPatch.Json.item.relations).Count -eq 1)
Check 'relation type saved' ($relPatch.Json.item.relations[0].type -eq '盟友')
$relBundle = Call GET ("/api/projects/" + $pid0) $null
$relA2 = @($relBundle.Json.characters) | Where-Object { $_.id -eq $relA.Json.item.id }
Check 'relations persisted in bundle' (@($relA2.relations).Count -eq 1)
Call DELETE ("/api/items/characters/" + $relB.Json.item.id) $null | Out-Null
$relAfter = Call GET ("/api/projects/" + $pid0) $null
$relA3 = @($relAfter.Json.characters) | Where-Object { $_.id -eq $relA.Json.item.id }
Check 'deleting target cleans relations' (@($relA3.relations).Count -eq 0)
Call DELETE ("/api/items/characters/" + $relA.Json.item.id) $null | Out-Null
Write-Host "`n[7] 内置资料库"
$lib = Call GET '/api/library' $null
Check 'library 200' ($lib.Status -eq 200)
Check 'library has 500+ items' ($lib.Json.libraryTotal -ge 500) ("total=" + $lib.Json.libraryTotal)
Check 'library categories' (@($lib.Json.categories.PSObject.Properties).Count -ge 4)
$libSearch = Call GET '/api/library?q=%E7%94%BB%E8%9B%87&category=%E6%88%90%E8%AF%AD' $null
Check 'library search' (@($libSearch.Json.items).Count -ge 1)
$importBody = @{ projectId = $pid0; items = @(
    @{ title = '冒烟素材A'; content = '一条用于自动化测试的素材'; category = '我的素材'; tags = @('测试') },
    @{ title = '冒烟素材B'; content = '第二条素材'; category = '灵感'; tags = @('测试') }
) }
$imp = Call POST '/api/library/import' $importBody
Check 'import materials' ($imp.Json.imported -eq 2)
$projMaterials = Call GET ("/api/projects/" + $pid0) $null
Check 'materials in bundle' (@($projMaterials.Json.materials).Count -ge 2)
$dup = Call POST '/api/library/import' $importBody
Check 'import dedup' ($dup.Json.imported -eq 0 -and $dup.Json.skipped -eq 2)
foreach ($m in @($projMaterials.Json.materials)) {
    if ($m.title -like '冒烟素材*') { Call DELETE ("/api/items/materials/" + $m.id) $null | Out-Null }
}
Write-Host "`n[8] 旧稿导入与人物状态"
$sample = "第一章 起点`n雨落在青石板上。`n`n第二章 风起`n灯楼的钟响了三次。`n`n第三章 夜雨`n苏晚灯提着一盏白灯走来。"
$impPre = Call POST '/api/import/preview' @{ text = $sample }
Check 'import preview 3 chapters' ($impPre.Json.total -eq 3)
Check 'import preview words' ($impPre.Json.totalWords -gt 0)

# .docx 解析：夹具 word/document.xml 里是标题 + 三章正文 + 一张表
$docxFixture = Join-Path $PSScriptRoot 'fixtures\sample.docx'
Check 'docx fixture exists' (Test-Path $docxFixture)
if (Test-Path $docxFixture) {
    $docxB64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($docxFixture))
    $docxRes = Call POST '/api/import/extract' @{ name = 'sample.docx'; data = $docxB64 }
    Check 'docx extract 200' ($docxRes.Status -eq 200)
    Check 'docx extract text' ($docxRes.Json.chars -gt 100)
    Check 'docx extract keeps paragraphs' ($docxRes.Json.text -match '灯下的信')
    Check 'docx extract skips table' (-not ($docxRes.Json.text -match '已回收'))
    $docxPre = Call POST '/api/import/preview' @{ text = $docxRes.Json.text }
    Check 'docx preview chapters' ($docxPre.Json.total -ge 3)
    $docxBad = Call POST '/api/import/extract' @{ name = 'novel.doc'; data = $docxB64 }
    Check 'docx rejects .doc' ($docxBad.Status -eq 400)
    $docxGarbage = Call POST '/api/import/extract' @{ name = 'bad.docx'; data = [Convert]::ToBase64String([byte[]](1..32)) }
    Check 'docx rejects garbage' ($docxGarbage.Status -eq 400)
}
$impCommit = Call POST '/api/import/commit' @{ text = $sample; mode = 'new'; title = '冒烟导入书'; makeSummaries = $true }
Check 'import commit' ($impCommit.Json.imported -eq 3)
$impProjId = $impCommit.Json.projectId
$impProject = Call GET ("/api/projects/" + $impProjId) $null
Check 'imported chapters persisted' ($impProject.Json.chapters.Count -eq 3)
Check 'imported summary generated' ([bool]$impProject.Json.chapters[0].summary)
$appendSample = "第四章 续章`n这一段是追加导入的。"
$append = Call POST '/api/import/commit' @{ text = $appendSample; mode = 'append'; projectId = $impProjId; makeSummaries = $false }
Check 'append import' ($append.Json.imported -eq 1)
$appendProject = Call GET ("/api/projects/" + $impProjId) $null
Check 'append chapter order' ($appendProject.Json.chapters.Count -eq 4)
Call DELETE ("/api/projects/" + $impProjId) $null | Out-Null

$seedStateChapter = $b.Json.chapters[1]
$seedStatePerson = $b.Json.characters[0]
$statePatch = Call PATCH ("/api/items/chapters/" + $seedStateChapter.id) @{ states = @(@{ characterId = $seedStatePerson.id; location = '灯楼三层'; condition = '左肩旧伤'; knowledge = '名字被勾掉'; goal = '找到灯册' }) }
Check 'chapter states saved' (@($statePatch.Json.item.states).Count -eq 1)
$statePreview = Call POST '/api/ai/preview' @{ projectId = $pid0; chapterId = $seedStateChapter.id; mode = 'continue' }
Check 'states enter context' ($statePreview.Json.messages[1].content -match '灯楼三层')
Check 'states section present' ($statePreview.Json.messages[1].content -match '人物状态')
Call PATCH ("/api/items/chapters/" + $seedStateChapter.id) @{ states = @() } | Out-Null
Write-Host "`n[9] 写前合同与门禁"
$gateCh = $b.Json.chapters[2]
$contract = @{ must = @('沈砚见到裴无咎'); avoid = @('苏晚灯死亡'); pov = '沈砚'; ending = '拿到名册' }
Call PATCH ("/api/items/chapters/" + $gateCh.id) @{ contract = $contract; content = '苏晚灯死亡。沈砚见到了裴无咎。' } | Out-Null
$contractPreview = Call POST '/api/ai/preview' @{ projectId = $pid0; chapterId = $gateCh.id; mode = 'continue' }
Check 'contract enters context' ($contractPreview.Json.messages[1].content -match '本章合同')
Check 'contract avoid enters context' ($contractPreview.Json.messages[1].content -match '不能出现')
$gateFail = Call POST ("/api/chapters/" + $gateCh.id + "/gate") @{}
Check 'gate blocks avoid item' ($gateFail.Json.gate.passed -eq $false)
Check 'gate fail count' ($gateFail.Json.gate.summary.fail -ge 1)
Call PATCH ("/api/items/chapters/" + $gateCh.id) @{ content = '沈砚见到了裴无咎，拿到了名册。' } | Out-Null
$gatePass = Call POST ("/api/chapters/" + $gateCh.id + "/gate") @{}
Check 'gate passes after fix' ($gatePass.Json.gate.passed -eq $true)
$gateBundle = Call GET ("/api/projects/" + $pid0) $null
$gateStored = @($gateBundle.Json.chapters) | Where-Object { $_.id -eq $gateCh.id }
Check 'gate stored on chapter' ($gateStored.gate.passed -eq $true)
Call PATCH ("/api/items/chapters/" + $gateCh.id) @{ content = ''; contract = @{} } | Out-Null
Write-Host "`n[10] 章级状态自动结算"
$autoCh = $b.Json.chapters[2]
Call PATCH ("/api/items/chapters/" + $autoCh.id) @{ content = '沈砚推开灯楼的门，看见裴无咎站在灯册前。苏晚灯跟在他身后，手腕上的旧疤露了出来。' } | Out-Null
$auto = Call POST ("/api/chapters/" + $autoCh.id + "/states/suggest") @{}
Check 'state suggest demo mode' ($auto.Json.demo -eq $true)
Check 'state suggest returns characters' (@($auto.Json.suggestions).Count -ge 2)
Check 'state suggest finds lead' ((@($auto.Json.suggestions) | ForEach-Object { $_.name }) -contains '沈砚')
Check 'state suggest has character id' ([bool]$auto.Json.suggestions[0].characterId)
Call PATCH ("/api/items/chapters/" + $autoCh.id) @{ content = ''; states = @(); contract = @{} } | Out-Null
Write-Host "`n[11] 候选重排"
$multi = Call POST '/api/ai/candidates' @{ projectId = $pid0; chapterId = $b.Json.chapters[0].id; mode = 'continue'; targetChars = 800; count = 3 }
Check 'candidates count 3' (@($multi.Json.candidates).Count -eq 3)
Check 'candidates demo' ($multi.Json.demo -eq $true)
Check 'candidates sorted' (($multi.Json.candidates[0].score -ge $multi.Json.candidates[1].score) -and ($multi.Json.candidates[1].score -ge $multi.Json.candidates[2].score))
Check 'candidates distinct' (@($multi.Json.candidates | ForEach-Object { $_.text } | Select-Object -Unique).Count -eq 3)
Check 'candidates scored' ($multi.Json.candidates[0].score -gt 0)
Write-Host "`n[12] 按任务路由"
$routes = @{
    draft = @{ model = 'draft-model'; temperature = 0.5 }
    plan  = @{ model = 'plan-model'; temperature = $null }
    check = @{ model = ''; temperature = 0.2 }
    state = @{ model = 'state-model'; temperature = $null }
}
$routePatch = Call PATCH '/api/ai/config' @{ routes = $routes }
Check 'routes saved' ($routePatch.Json.routes.draft.model -eq 'draft-model')
$routeCfg = Call GET '/api/ai/config' $null
Check 'routes persisted' ($routeCfg.Json.routes.plan.model -eq 'plan-model')
$pvDraft = Call POST '/api/ai/preview' @{ projectId = $pid0; chapterId = $b.Json.chapters[0].id; mode = 'continue' }
Check 'draft route applied' ($pvDraft.Json.task -eq 'draft' -and $pvDraft.Json.model -eq 'draft-model')
$pvPlan = Call POST '/api/ai/preview' @{ projectId = $pid0; chapterId = $b.Json.chapters[0].id; mode = 'outline' }
Check 'plan route applied' ($pvPlan.Json.task -eq 'plan' -and $pvPlan.Json.model -eq 'plan-model')
$pvCheck = Call POST '/api/ai/preview' @{ projectId = $pid0; chapterId = $b.Json.chapters[0].id; mode = 'summary' }
Check 'check route empty model' ($pvCheck.Json.task -eq 'check' -and $pvCheck.Json.route.model -eq '')
$routesReset = @{
    draft = @{ model = ''; temperature = $null }
    plan  = @{ model = ''; temperature = $null }
    check = @{ model = ''; temperature = $null }
    state = @{ model = ''; temperature = $null }
}
$routeReset = Call PATCH '/api/ai/config' @{ routes = $routesReset }
Check 'routes reset' ($routeReset.Json.routes.draft.model -eq '' -and $null -eq $routeReset.Json.routes.draft.temperature)
Write-Host "`n[13] 本地检索"
$qSearch = [System.Uri]::EscapeDataString('灯楼')
$search = Call GET ("/api/search?projectId=" + $pid0 + "&q=" + $qSearch + "&limit=10") $null
Check 'search returns hits' ($search.Json.total -gt 0)
Check 'search sorted' ($search.Json.results[0].score -ge $search.Json.results[-1].score)
$qPerson = [System.Uri]::EscapeDataString('沈砚')
$charSearch = Call GET ("/api/search?projectId=" + $pid0 + "&q=" + $qPerson + "&type=character") $null
Check 'search type filter' (@($charSearch.Json.results | Where-Object { $_.type -ne 'character' }).Count -eq 0)
$semPatch = Call PATCH '/api/ai/config' @{ semanticSearch = $true; semanticTopK = 3 }
Check 'semantic enabled' ($semPatch.Json.semanticSearch -eq $true)
$semPreview = Call POST '/api/ai/preview' @{ projectId = $pid0; chapterId = $b.Json.chapters[0].id; mode = 'continue'; instruction = '沈砚' }
Check 'retrieval in context' ($semPreview.Json.stats.retrieval -gt 0)
Check 'retrieval section present' ($semPreview.Json.messages[1].content -match '语义检索召回')
Call PATCH ("/api/items/chapters/" + $b.Json.chapters[2].id) @{ content = '未来剧透：裴无咎是最终黑手。' } | Out-Null
$futurePreview = Call POST '/api/ai/preview' @{ projectId = $pid0; chapterId = $b.Json.chapters[0].id; mode = 'continue'; instruction = '最终黑手' }
Check 'retrieval ignores future chapters' ($futurePreview.Json.messages[1].content -notmatch '未来剧透')
Call PATCH ("/api/items/chapters/" + $b.Json.chapters[2].id) @{ content = '' } | Out-Null
Call PATCH '/api/ai/config' @{ semanticSearch = $false; semanticTopK = 3 } | Out-Null
Write-Host "`n[14] 保存冲突"
$conflictBundle = Call GET ("/api/projects/" + $pid0) $null
$conflictCh = $conflictBundle.Json.chapters[0]
$rev0 = [int]($conflictCh.rev)
$originalContent = $conflictCh.content
$revFirst = Call PATCH ("/api/items/chapters/" + $conflictCh.id) @{ content = 'CONFLICT-REV1'; baseRev = $rev0 }
Check 'chapter rev increments' ($revFirst.Json.item.rev -eq ($rev0 + 1))
$stale = Call PATCH ("/api/items/chapters/" + $conflictCh.id) @{ content = 'STALE'; baseRev = $rev0 }
Check 'stale save 409' ($stale.Status -eq 409)
Check 'conflict returns server item' ($stale.Json.conflict -eq $true -and $stale.Json.item.content -eq 'CONFLICT-REV1')
$force = Call PATCH ("/api/items/chapters/" + $conflictCh.id) @{ content = 'FORCED'; baseRev = $rev0; force = $true }
Check 'force overwrite' ($force.Json.item.rev -eq ($rev0 + 2))
Call PATCH ("/api/items/chapters/" + $conflictCh.id) @{ content = $originalContent } | Out-Null
Write-Host "`n[15] 新建项目 CRUD"
$new = Call POST '/api/projects' @{ title = '冒烟测试项目'; genre = '测试'; logline = '只用于自动化验证'; styleGuide = '短句。' }
Check 'create project 200' ($new.Status -eq 200)
$projId = $new.Json.project.id
Check 'project has id' ([bool]$projId)
$nb = Call GET ("/api/projects/" + $projId) $null
Check 'new project seeds chapter 1' ($nb.Json.chapters.Count -eq 1)
$cid = $nb.Json.chapters[0].id
$patch = Call PATCH ("/api/items/chapters/" + $cid) @{ title = '第一章 测试'; content = '第一段。第二段。'; outline = '测试章纲'; status = 'done' }
Check 'patch chapter 200' ($patch.Status -eq 200)
Check 'patch persisted' ($patch.Json.item.content -eq '第一段。第二段。')
$chap2 = Call POST '/api/items' @{ collection = 'chapters'; projectId = $projId; data = @{ title = '第二章' } }
Check 'create chapter 200' ($chap2.Status -eq 200)
Check 'chapter auto order' ($chap2.Json.item.order -eq 2)
$char = Call POST '/api/items' @{ collection = 'characters'; projectId = $projId; data = @{ name = '测试角色'; role = '主角'; secret = '秘密' } }
Check 'create character' ($char.Status -eq 200)
$lore = Call POST '/api/items' @{ collection = 'lore'; projectId = $projId; data = @{ title = '测试规则'; category = '规则'; keywords = @('测试'); content = '规则内容'; alwaysOn = $true } }
Check 'create lore' ($lore.Status -eq 200)
$fs = Call POST '/api/items' @{ collection = 'foreshadows'; projectId = $projId; data = @{ title = '测试伏笔'; status = 'planted' } }
Check 'create foreshadow' ($fs.Status -eq 200)
$ol = Call POST '/api/items' @{ collection = 'outline'; projectId = $projId; data = @{ title = '测试卷'; level = 'volume'; summary = '概要' } }
Check 'create outline' ($ol.Status -eq 200)
$del = Call DELETE ("/api/items/characters/" + $char.Json.item.id) $null
Check 'delete item 200' ($del.Status -eq 200)

Write-Host "`n[16] 导出"
$md = Call GET ("/api/projects/" + $projId + "/export?format=md") $null
Check 'export md 200' ($md.Status -eq 200)
Check 'export md contains title' ($md.Text -match '冒烟测试项目')
Check 'export md contains chapter' ($md.Text -match '第一章 测试')
$txt = Call GET ("/api/projects/" + $projId + "/export?format=txt") $null
Check 'export txt 200' ($txt.Status -eq 200)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$epubFile = Join-Path $env:TEMP 'inkweave-smoke-export.epub'
Invoke-WebRequest -Uri ($Base + '/api/projects/' + $projId + '/export?format=epub') -OutFile $epubFile -UseBasicParsing
$zip = [System.IO.Compression.ZipFile]::OpenRead($epubFile)
$epubNames = @($zip.Entries | ForEach-Object { $_.FullName })
$zip.Dispose()
Check 'export epub zip' ($epubNames -contains 'mimetype' -and $epubNames -contains 'OEBPS/content.opf')
Check 'export epub has chapter' (@($epubNames | Where-Object { $_ -like 'OEBPS/text/*' }).Count -ge 1)
Remove-Item $epubFile -Force -ErrorAction SilentlyContinue
$docxFile = Join-Path $env:TEMP 'inkweave-smoke-export.docx'
Invoke-WebRequest -Uri ($Base + '/api/projects/' + $projId + '/export?format=docx') -OutFile $docxFile -UseBasicParsing
$zip = [System.IO.Compression.ZipFile]::OpenRead($docxFile)
$docxNames = @($zip.Entries | ForEach-Object { $_.FullName })
$zip.Dispose()
Check 'export docx zip' ($docxNames -contains '[Content_Types].xml' -and $docxNames -contains 'word/document.xml')
Check 'export docx has styles' ($docxNames -contains 'word/styles.xml')
Remove-Item $docxFile -Force -ErrorAction SilentlyContinue

Write-Host "`n[17] 错误处理"
$nf = Call GET '/api/projects/not-exist' $null
Check 'unknown project 404' ($nf.Status -eq 404)
$bad = Call POST '/api/projects' @{ title = '' }
Check 'empty title 400' ($bad.Status -eq 400)

Write-Host "`n[18] 去 AI 味"
$aiTone = '不是他不懂，而是他不愿意说。仿佛整个世界都安静了，因为他知道，这一切才刚刚开始。'
$ds = Call POST '/api/deslop/scan' @{ text = $aiTone }
Check 'deslop scan 200' ($ds.Status -eq 200)
Check 'deslop scan finds patterns' ($ds.Json.scan.hits.Count -ge 2) ("hits=" + $ds.Json.scan.hits.Count)
Check 'deslop scan score positive' ($ds.Json.scan.score -gt 0)
Check 'deslop scan categories' ($ds.Json.scan.categories.'句式' -ge 1 -and $ds.Json.scan.categories.'情绪' -ge 1)
$clean = Call POST '/api/deslop/scan' @{ text = '雨落在青石板上。他推开门，没有立刻进去。' }
Check 'deslop clean text no hits' ($clean.Json.scan.hits.Count -eq 0 -and $clean.Json.scan.score -eq 0)
$dsSug = Call POST ('/api/chapters/' + $cid + '/deslop/suggest') @{ text = $aiTone }
Check 'deslop suggest 200' ($dsSug.Status -eq 200)
Check 'deslop suggest returns rewrite' ($dsSug.Json.suggestions.Count -ge 1 -and $dsSug.Json.suggestions[0].original -ne $dsSug.Json.suggestions[0].rewrite)
Check 'deslop suggest demo flag' ($dsSug.Json.demo -eq $true)
$dsEmpty = Call POST ('/api/chapters/' + $cid + '/deslop/suggest') @{ text = '雨落在青石板上。' }
Check 'deslop clean suggest empty' ($dsEmpty.Json.suggestions.Count -eq 0)

Write-Host "`n[19] 章节提交与事实账本"
$ledgerChar = Call POST '/api/items' @{ collection = 'characters'; projectId = $projId; data = @{ name = '林远'; role = '主角' } }
Call PATCH ('/api/items/chapters/' + $cid) @{ content = '林远站在门口，知道秘密。他推开门。'; baseRev = $patch.Json.item.rev } | Out-Null
$ledgerText = '林远站在门口，知道秘密。他推开门。'
$ext = Call POST ('/api/chapters/' + $cid + '/commit/extract') @{ text = $ledgerText }
Check 'commit extract 200' ($ext.Status -eq 200)
Check 'commit extract finds fact' ($ext.Json.facts.Count -ge 1) ("facts=" + $ext.Json.facts.Count)
Check 'commit extract demo flag' ($ext.Json.demo -eq $true)
$ledgerBody = @{
    facts = @(@{ subject = '林远'; predicate = '站在'; object = '门口'; quote = '林远站在门口' })
    readerKnown = @('林远知道秘密')
    authorTruth = @('秘密与灯楼旧案有关')
}
$commit = Call POST ('/api/chapters/' + $cid + '/commit') $ledgerBody
Check 'chapter commit 200' ($commit.Status -eq 200)
Check 'ledger facts stored' ($commit.Json.ledger.facts.Count -eq 1)
Check 'ledger readerKnown stored' ($commit.Json.ledger.readerKnown.Count -eq 1)
Check 'ledger authorTruth stored' ($commit.Json.ledger.authorTruth.Count -eq 1)
Check 'ledger committedAt set' ([bool]$commit.Json.ledger.committedAt)
$ledgerBundle = Call GET ('/api/projects/' + $projId) $null
$ledgerCh = @($ledgerBundle.Json.chapters) | Where-Object { $_.id -eq $cid }
Check 'ledger survives bundle read' ($ledgerCh.ledger.facts.Count -eq 1)
$ledgerPreview = Call POST '/api/ai/preview' @{ projectId = $projId; chapterId = $chap2.Json.item.id; mode = 'continue' }
Check 'ledger facts injected' ($ledgerPreview.Json.stats.ledgerFacts -ge 1)
Check 'reader known injected' ($ledgerPreview.Json.stats.readerKnown -ge 1)
Check 'author truth hidden from prose' ($ledgerPreview.Json.stats.authorTruth -eq 0)
$ledgerVariant = Call POST '/api/ai/preview' @{ projectId = $projId; chapterId = $chap2.Json.item.id; mode = 'consistency' }
Check 'author truth in consistency' ($ledgerVariant.Json.stats.authorTruth -ge 1)
$ledgerVersions = Call GET ('/api/chapters/' + $cid + '/versions') $null
Check 'commit snapshots version' (@($ledgerVersions.Json.versions | Where-Object { $_.note -eq '章节提交前自动备份' }).Count -ge 1)

Write-Host "`n[20] 多维审稿与自动修订"
$audit = Call POST ('/api/chapters/' + $b.Json.chapters[0].id + '/audit') @{ useModel = $false }
Check 'audit 200' ($audit.Status -eq 200)
Check 'audit has dimensions' ($audit.Json.audit.dimensions.Count -ge 6) ("dims=" + $audit.Json.audit.dimensions.Count)
Check 'audit score range' ($audit.Json.audit.score -ge 0 -and $audit.Json.audit.score -le 100)
$revise = Call POST ('/api/chapters/' + $b.Json.chapters[0].id + '/revise') @{ rounds = 1 }
Check 'revise 200' ($revise.Status -eq 200)
Check 'revise returns text' ([bool]$revise.Json.text)
Check 'revise has before/after' ($revise.Json.before.score -ge 0 -and $revise.Json.after.score -ge 0)
Check 'revise demo flag' ($revise.Json.demo -eq $true)
$opening = Call GET ('/api/projects/' + $pid0 + '/opening') $null
Check 'opening 200' ($opening.Status -eq 200)
Check 'opening audits 3 chapters' ($opening.Json.chapters.Count -eq 3)
Check 'opening average set' ($opening.Json.average -ge 0)

Write-Host "`n[21] 风格圣经"
$styleText = '雨落在青石板上。他没回头。「你来了。」她说。灯影晃了一下，门外没人。'
$style = Call POST ('/api/projects/' + $projId + '/style/analyze') @{ text = $styleText; useModel = $false }
Check 'style analyze 200' ($style.Status -eq 200)
Check 'style metrics set' ($style.Json.styleBible.metrics.chars -eq $styleText.Length)
Check 'style rules set' ($style.Json.styleBible.rules.Count -ge 1)
Check 'style analyzedAt set' ([bool]$style.Json.styleBible.analyzedAt)
$stylePreview = Call POST '/api/ai/preview' @{ projectId = $projId; chapterId = $chap2.Json.item.id; mode = 'continue' }
Check 'style bible injected' ($stylePreview.Json.stats.styleBible -eq $true)
$stylePatch = Call PATCH ('/api/projects/' + $projId) @{ styleSamples = '新的样本文字。' }
Check 'style sample edit clears stale analysis' (-not [bool]$stylePatch.Json.project.styleBible.analyzedAt)

Write-Host "`n[22] 拆书与市场调研"
$decon = Call POST ('/api/projects/' + $projId + '/deconstruct') @{ useModel = $false }
Check 'deconstruct 200' ($decon.Status -eq 200)
Check 'deconstruct has metrics' ($decon.Json.deconstruction.metrics.chapters -ge 2)
Check 'deconstruct has patterns' ($decon.Json.deconstruction.patterns.Count -ge 3)
Check 'deconstruct has chapter rows' ($decon.Json.deconstruction.chapters.Count -ge 1)
$marketEntries = "我在末世种田｜番茄｜末世,种田,爽文｜囤物资后反杀`n修仙模拟器｜起点｜玄幻,升级,系统｜开局一条狗"
$market = Call POST ('/api/projects/' + $projId + '/market') @{ platform = '番茄'; genre = '都市脑洞'; notes = '观察：末世囤货和系统流入场快'; entriesText = $marketEntries; useModel = $false }
Check 'market 200' ($market.Status -eq 200)
Check 'market entries parsed' ($market.Json.report.entryCount -eq 2)
Check 'market tags aggregated' ($market.Json.report.tagCounts.'末世' -eq 1 -and $market.Json.report.tagCounts.'升级' -eq 1)
$marketBundle = Call GET ('/api/projects/' + $projId) $null
Check 'market survives bundle read' ($marketBundle.Json.project.market.entries.Count -eq 2)

Write-Host "`n[23] 提示词工坊"
$prompts = Call GET ('/api/prompts?projectId=' + $projId) $null
Check 'prompts 200' ($prompts.Status -eq 200)
Check 'builtin prompts present' (@($prompts.Json.prompts | Where-Object { $_.builtin }).Count -ge 10)
$customPrompt = Call POST '/api/prompts' @{ projectId = $projId; title = '自定义测试模板'; category = '测试'; mode = 'continue'; content = '自定义任务：{{title}}。补充：{{instruction}}' }
Check 'prompt create 200' ($customPrompt.Status -eq 200)
$promptId = $customPrompt.Json.prompt.id
$promptPreview = Call POST '/api/ai/preview' @{ projectId = $projId; chapterId = $chap2.Json.item.id; mode = 'continue'; instruction = '保留伏笔'; promptTemplateId = $promptId }
Check 'prompt template in preview' ($promptPreview.Json.stats.promptTemplate -eq '自定义测试模板')
Check 'prompt template rendered' ($promptPreview.Json.messages[1].content -match '自定义任务：第二章' -and $promptPreview.Json.messages[1].content -match '保留伏笔')
$promptPatch = Call PATCH ('/api/prompts/' + $promptId) @{ content = '更新任务：{{title}}' }
Check 'prompt patch 200' ($promptPatch.Status -eq 200)
$promptDelete = Call DELETE ('/api/prompts/' + $promptId) $null
Check 'prompt delete 200' ($promptDelete.Status -eq 200)

Write-Host "`n[24] Skill 工作流"
$skills = Call GET ('/api/skills?projectId=' + $projId) $null
Check 'skills 200' ($skills.Status -eq 200)
Check 'builtin skills present' (@($skills.Json.skills | Where-Object { $_.builtin }).Count -ge 3)
Check 'agent skill present' (@($skills.Json.skills | Where-Object { $_.id -eq 'builtin-agent-collab' }).Count -eq 1)
$customSkill = Call POST '/api/skills' @{ projectId = $projId; title = '测试工作流'; description = '两步测试'; steps = @(@{ label = '续写'; mode = 'continue'; instruction = '续写约 {{target}} 字。'; targetChars = 200 }, @{ label = '摘要'; mode = 'summary'; instruction = '总结刚才的内容。'; targetChars = 120 }) }
Check 'skill create 200' ($customSkill.Status -eq 200)
$skillId = $customSkill.Json.skill.id
$skillRun = Call POST ('/api/skills/' + $skillId + '/run') @{ chapterId = $chap2.Json.item.id }
Check 'skill run 200' ($skillRun.Status -eq 200)
Check 'skill runs all steps' ($skillRun.Json.run.outputs.Count -eq 2)
Check 'skill has final text' ([bool]$skillRun.Json.run.finalText)
Check 'skill has checks' ($skillRun.Json.run.outputs[0].check.type -eq 'audit')
$agentSkillRun = Call POST '/api/skills/builtin-agent-collab/run' @{ chapterId = $chap2.Json.item.id }
Check 'agent skill run 200' ($agentSkillRun.Status -eq 200)
Check 'agent role in outputs' ($agentSkillRun.Json.run.outputs[0].agent -eq '策划')
$skillDelete = Call DELETE ('/api/skills/' + $skillId) $null
Check 'skill delete 200' ($skillDelete.Status -eq 200)

Write-Host "`n[25] 向量配置与混合检索回退"
$vecCfg = Call PATCH '/api/ai/config' @{ embeddingUrl = 'http://127.0.0.1:9/embeddings'; embeddingModel = 'mock-embed'; embeddingApiKey = 'test-key'; hybridSearch = $true }
Check 'vector config 200' ($vecCfg.Status -eq 200)
Check 'vector key masked' ($vecCfg.Json.hasEmbeddingKey -eq $true -and -not ($vecCfg.Json.PSObject.Properties.Name -contains 'embeddingApiKey'))
Check 'vector config persisted' ($vecCfg.Json.embeddingUrl -match 'embeddings' -and $vecCfg.Json.hybridSearch -eq $true)
$hybrid = Call GET ('/api/search?projectId=' + $projId + '&q=' + [uri]::EscapeDataString('测试') + '&hybrid=1') $null
Check 'hybrid search fallback 200' ($hybrid.Status -eq 200 -and $hybrid.Json.hybrid -eq $true)

Write-Host "`n[26] 章节分支"
$branch = Call POST ('/api/chapters/' + $cid + '/branches') @{ name = '原始分支'; note = '测试命名分支' }
Check 'branch create 200' ($branch.Status -eq 200)
Check 'branch has content' ([bool]$branch.Json.branch.content)
$branchId = $branch.Json.branch.id
$branchContent = $branch.Json.branch.content
$branchList = Call GET ('/api/chapters/' + $cid + '/branches') $null
Check 'branch list has branch' (@($branchList.Json.branches | Where-Object { $_.id -eq $branchId }).Count -eq 1)
$branchPatch = Call PATCH ('/api/items/chapters/' + $cid) @{ content = '分支切换前的改写稿。' }
Check 'chapter content changed' ($branchPatch.Json.item.content -eq '分支切换前的改写稿。')
$branchRestore = Call POST ('/api/chapters/' + $cid + '/branches/' + $branchId + '/restore') @{}
Check 'branch restore 200' ($branchRestore.Status -eq 200 -and $branchRestore.Json.chapter.content -eq $branchContent)
$branchVersions = Call GET ('/api/chapters/' + $cid + '/versions') $null
Check 'branch switch snapshots current' (@($branchVersions.Json.versions | Where-Object { $_.note -eq '切换分支前自动备份' }).Count -ge 1)
$branchRename = Call PATCH ('/api/chapters/' + $cid + '/branches/' + $branchId) @{ name = '改名分支' }
Check 'branch rename 200' ($branchRename.Json.branch.name -eq '改名分支')
$branchDelete = Call DELETE ('/api/chapters/' + $cid + '/branches/' + $branchId) $null
Check 'branch delete 200' ($branchDelete.Status -eq 200)

Write-Host "`n[27] 清理"
$d = Call DELETE ("/api/projects/" + $projId) $null
Check 'delete project 200' ($d.Status -eq 200)
$gone = Call GET ("/api/projects/" + $projId) $null
Check 'project gone' ($gone.Status -eq 404)

Write-Host "`n== 结果：$script:Pass 通过 / $script:Fail 失败 ==" -ForegroundColor $(if ($script:Fail -eq 0) { 'Green' } else { 'Red' })
if ($script:Fail -gt 0) { exit 1 }
