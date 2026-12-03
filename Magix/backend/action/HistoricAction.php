<?php
    require_once("action/CommonAction.php");
    require_once("action/DAO/HistoricDAO.php");

    class HistoricAction extends CommonAction {

        public function __construct() {
            parent::__construct(CommonAction::$VISIBILITY_PUBLIC);
        }

        protected function executeAction() {
            $result = null;

            if($_POST["action"] === "CLEAR"){
                HistoricDAO::clearHistory($_SESSION["username"]);
            }
            else if($_POST["action"] === "GET"){
                $history = HistoricDAO::getHistory();
                $username = $_SESSION["username"] ?? null;
                $win = 0;
                $losses = 0;

                // nombre victoires et defaites
                foreach($history as $game){
                    if($username !== null && ($game["player1"] === $username || $game["player2"] === $username)){
                        if($game["winner"] === $username){
                            $win++;
                        }
                        else{
                            $losses++;
                        }
                    }
                }

                // calcul du ratio
                if($losses === 0 ){
                    $ratio = $win;
                }
                else{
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
            else{
                return null;
            }
        }
    }