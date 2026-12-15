"""
매일 지정 시각에 키워드 순위를 자동 수집하는 스케줄러
"""

import logging
import schedule
import time
from datetime import date

from config import KEYWORDS, SCHEDULE_TIME, SCHEDULE_ENABLED
from scraper import run_all_keywords
from database import init_db, save_results
from notifier import send_slack

logger = logging.getLogger(__name__)


def collect_once() -> None:
    """키워드 순위 1회 수집 → 저장 → 슬랙 전송."""
    today = date.today()
    logger.info("===== 순위 수집 시작 (%s) =====", today)
    try:
        results = run_all_keywords(KEYWORDS)
        save_results(results)
        send_slack(results, check_date=today)
        logger.info("===== 순위 수집 완료 =====")
    except Exception as e:
        logger.exception("순위 수집 중 오류 발생: %s", e)


def run_scheduler() -> None:
    """
    스케줄러 실행.
    - 시작 즉시 1회 수집
    - 이후 매일 SCHEDULE_TIME에 자동 수집
    """
    if not SCHEDULE_ENABLED:
        logger.info("스케줄러 비활성화 상태 (SCHEDULE_ENABLED=False). 종료합니다.")
        return

    init_db()

    collect_once()

    for day in [
        schedule.every().monday,
        schedule.every().tuesday,
        schedule.every().wednesday,
        schedule.every().thursday,
        schedule.every().friday,
    ]:
        day.at(SCHEDULE_TIME).do(collect_once)
    logger.info("스케줄러 등록: 평일(월~금) %s 자동 수집", SCHEDULE_TIME)

    while True:
        schedule.run_pending()
        time.sleep(60)
