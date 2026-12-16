# PC 직접통신 설정 (v396)

기존 v393 Tailscale Serve와 연결 코드를 유지합니다. 통신 서버를 자동 실행하려면 아래 네 파일을 같은 폴더에 저장합니다.
- hanine-sync.py
- hanine-sync-supervisor.py
- Install-Hanine-Sync.ps1
- Hanine-Sync-Auto-Install.cmd

Windows에 Python 3.10 이상이 설치되어 있어야 합니다.
기존 서버 창을 켜 둔 채 Hanine-Sync-Auto-Install.cmd를 실행합니다.
SUCCESS 표시가 나오면 기존 Hanine-Sync-Start 창만 닫고 새 서버가 포트를 인계할 수 있게 합니다.
실전 자동매매 중에는 새로고침하기 전에 직접 중지하고 주문 상태를 확인하세요.
PC와 휴대폰에서 새로고침하면 기존 주소 및 연결 정보로 재연결합니다.

Windows 사용자 로그인 시 작업 스케줄러의 HaninePrivateSync 작업이 pythonw.exe로 통신 서버를 시작합니다. 실행 시간 제한 없음, 중복 작업 방지, 오류 재시작 설정을 사용합니다.
별도 검은 창이 필요 없으며 서버가 종료되거나 포트가 사용 중이면 재시도합니다.
로그: %LOCALAPPDATA%\HanineDesktop\DirectSync\sync.log
설치 실패 시 기존 통신 서버를 종료하지 마세요.
자동 실행 해제: 작업 스케줄러에서 HaninePrivateSync 작업을 종료하고 삭제합니다.

처음 연결하는 기기에는 Tailscale 설치, 같은 계정 로그인, Tailscale Serve 설정이 필요합니다.
관리자 PowerShell에서 기존 Serve 구성이 없는지 tailscale serve status로 확인한 다음 tailscale serve --bg http://127.0.0.1:18765 를 실행합니다.
Funnel은 사용하지 않습니다. 출력된 HTTPS 주소를 앱 양쪽에 저장하고 휴대폰 연결 코드를 PC에 입력합니다.
기기 연결 해제를 직접 누르지 않는 한 기존 연결 정보를 유지하며 일시적인 접속 장애에는 자동 재연결합니다.
PC 절전, 인터넷 장애, 휴대폰 백그라운드 중단은 막을 수 없습니다. 연결이 확인되지 않으면 원격 자동매매 제어를 비활성화합니다.
