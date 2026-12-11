<?php
    require_once("action/CommonAction.php");
    require_once("action/DAO/HistoricDAO.php");

    class HistoricAction extends CommonAction {

        public function __construct() {
            parent::__construct(CommonAction::$VISIBILITY_PUBLIC);
        }

        protected function executeAction() {
            $result = null;
            $action = $_POST["action"] ?? null;

            if ($action === "CLEAR") {
                if (($_SESSION["visibility"] ?? self::$VISIBILITY_PUBLIC) < self::$VISIBILITY_MEMBER) {
                    $result = "UNAUTHORIZED";
                    return compact("result");
                }
                try {
                    HistoricDAO::clearHistory();
                    $result = "CLEARED";
                } catch (Throwable $e) {
                    $result = "DB_ERROR";
                }
                return compact("result");
            }
            else if ($action === "GET") {
                try {
                    $history = HistoricDAO::getHistory();
                } catch (Throwable $e) {
                    $result = "DB_ERROR";
                    return compact("result");
                }
                $username = $_SESSION["username"] ?? null;
                $win = 0;
                $losses = 0;

                // nombre victoires et defaites
                foreach ($history as $game) {
                    if ($username !== null && ($game["player_1"] === $username || $game["player_2"] === $username)) {
                        if ($game["winner"] === $username) {
                            $win++;
                        }
                        else {
                            $losses++;
                        }
                    }
                }

                // calcul du ratio
                if ($losses === 0) {
                    $ratio = $win;
                }
                else {
                    $ratio = round($win / $losses, 2);
                }
                
                $totalGames = $win + $losses;
                $winRate = $totalGames > 0 ? round(($win / $totalGames) * 100, 2) : 0;
                $result = [
                    "history" => $history,
                    "win" => $win,
                    "losses" => $losses,
                    "ratio" => $ratio,
                    "totalGames" => $totalGames,
                    "winRate" => $winRate
                ];
                return compact("result");
            }
            else {
                return compact("result");
            }
        }
    }