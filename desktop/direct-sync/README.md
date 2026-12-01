# PC 직접통신 설정 (v393)

ntfy.sh 대신 PC에서 실행되는 전용 서버와 Tailscale Serve를 사용합니다.
기존 웹앱 주소와 Windows 로그인, API 키 저장소, 연결 코드, 설정 병합 및 자동매매 제어 규칙은 그대로입니다.
이 서버는 주문을 직접 실행하지 않으며 암호화된 메시지만 메모리에서 전달합니다.

## 처음 한 번
1. PC와 휴대폰에 Tailscale을 설치하고 같은 계정으로 로그인합니다. https://tailscale.com/download
2. PC에 Python 3.10 이상을 설치합니다. https://www.python.org/downloads/windows/
3. 이 폴더의 hanine-sync.py 및 Hanine-Sync-Start.cmd를 같은 폴더에 저장하고 Hanine-Sync-Start.cmd를 실행합니다. 창을 닫으면 통신이 중단됩니다.
4. Windows 관리자 PowerShell에서 tailscale serve status를 먼저 실행해 기존 서비스가 없는지 확인합니다. 기존 서비스가 있다면 덮어쓰지 말고 관리자에게 문의하세요.
5. 관리자 PowerShell에서 다음 명령을 실행합니다. HTTPS 허용 안내가 나오면 Tailscale 관리 화면에서 활성화합니다.

    tailscale serve --bg http://127.0.0.1:18765

6. 출력된 https://PC이름.tailnet이름.ts.net 주소를 복사합니다. 공개 인터넷 노출용 Funnel은 사용하지 않습니다.
7. PC 프로그램과 휴대폰의 기존 웹앱을 새로고침합니다. 설정의 기기 동기화에서 같은 HTTPS 주소를 입력하고 직접통신 주소 저장 / 재연결을 누릅니다. 브라우저에서 로컬 네트워크 접속 허용을 요청하면 승인합니다.
8. 이전 연결 정보가 양쪽에 남아 있다면 그대로 재연결합니다. 새 연결이면 기존 방식대로 휴대폰 연결 코드를 PC에 입력합니다.

## 사용 중
- PC가 켜져 있고 통신 서버 창이 열려 있으며 양쪽 Tailscale 연결이 살아 있어야 합니다.
- PC 재부팅 후에는 Hanine-Sync-Start.cmd를 다시 실행합니다. tailscale serve --bg 설정은 유지됩니다.
- 전화기 원격 제어 전에는 PC 확인 시각과 ON/OFF 상태를 직접 확인하세요. 연결이 끊기면 원격 제어 버튼은 비활성화됩니다.
- 자동매매 시작 전에 실계좌 주문 없이 설정 변경과 상태 확인을 양쪽에서 검증하세요.
- GitHub Pages 주소의 저장소를 그대로 사용하므로 다른 사이트 주소로 앱을 옮길 필요는 없습니다.
- 일일 메시지 한도는 없지만 PC 메모리, 네트워크, 동시 연결 수 보호 제한은 있습니다.
- Tailscale이 직접 경로를 만들지 못하면 자체 암호화 중계망을 사용할 수 있습니다.
- 서버는 127.0.0.1에만 바인딩하며 HTTPS는 Tailscale Serve가 처리합니다. 다른 웹 출처의 요청은 거부합니다. 연결 코드는 비밀번호처럼 보호하세요.
