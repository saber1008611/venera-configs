// 开发期诊断：用 dart:io 复现 VeneraX 的章节图片请求；不改应用或源。
// 用法：dart run mynos_windows_http_probe.dart [proxyHost:port]
import "dart:convert";
import "dart:io";

Future<void> main(List<String> args) async {
  final here = File.fromUri(Platform.script).parent.path;
  final file = File("$here\\evidence\\rankings_0104\\windows\\image_request_probe.json");
  final cfg = jsonDecode(await file.readAsString()) as Map<String, dynamic>;
  final url = Uri.parse(cfg["url"] as String);
  final headers = Map<String, dynamic>.from(cfg["headers"] as Map);
  headers.remove("http_client");
  final client = HttpClient()..connectionTimeout = const Duration(seconds: 15);
  if (args.isNotEmpty) {
    client.findProxy = (_) => "PROXY ${args[0]}";
  } else {
    client.findProxy = (_) => "DIRECT";
  }
  print("url=$url mode=${args.isEmpty ? "DIRECT" : "PROXY ${args[0]}"}");
  try {
    final req = await client.getUrl(url);
    req.followRedirects = true;
    headers.forEach((k, v) => req.headers.set(k, "$v"));
    final res = await req.close().timeout(const Duration(seconds: 25));
    final bytes = await res.fold<List<int>>([], (a, c) => a..addAll(c));
    print("status=${res.statusCode} bytes=${bytes.length} error=${res.headers.value("x-error-info")} magic=${bytes.take(4).toList()} contentEncoding=${res.headers.value("content-encoding")}");
    if (res.statusCode != 200 && bytes.isNotEmpty) {
      print(utf8.decode(bytes.take(300).toList(), allowMalformed: true));
    }
  } catch (e) {
    print("EXCEPTION $e");
  } finally {
    client.close(force: true);
  }
}
