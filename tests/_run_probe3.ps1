$ai = New-Object -ComObject Illustrator.Application
$code = 'try { var h = $.evalFile("D:/deepseek harness/GongZuoQv/BetterRotate/jsx/host.jsx"); var r = $.evalFile("D:/deepseek harness/GongZuoQv/BetterRotate/tests/_probe_group_geom.jsx"); var f = new File(Folder.temp.fsName + "/br_g2.txt"); f.encoding="UTF-8"; f.open("w"); f.write(String(r)); f.close(); "done" } catch (e) { var f2 = new File(Folder.temp.fsName + "/br_g2.txt"); f2.encoding="UTF-8"; f2.open("w"); f2.write("ERR " + e.message + " line " + e.line); f2.close(); "err" }'
$null = $ai.DoJavaScript($code)
