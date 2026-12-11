<?php
    require_once("action/CommonAction.php");
    require_once("action/DAO/HistoricDAO.php");

    class gameStateAction extends CommonAction {

        public function __construct() {
            parent::__construct(CommonAction::$VISIBILITY_MEMBER);
        }

        protected function executeAction() {
            $result = null;

            if(!empty($_SESSION["key"])){
                $data = [];
                $data["key"] = $_SESSION["key"];
                $result = parent::callAPI("games/state", $data);
                if(is_object($result)){
                    if(isset($result->opponent->username)){
                        $_SESSION["opponent"] = $result->opponent->username;
                    }
                    $_SESSION["gameSaved"] = false;
                }
                else if (($result === "LAST_GAME_WON" || $result === "LAST_GAME_LOST") && isset($_SESSION["gameSaved"]) && $_SESSION["gameSaved"] === false && !empty($_SESSION["opponent"]) && !empty($_SESSION["username"])){
                    // Si la game est fini et que la game est pas encore sauvegardé, on sauvegarde la game dans l'historique
                    $winner = ($result === "LAST_GAME_WON" ? $_SESSION["username"] : $_SESSION["opponent"]);
                    try {
                        HistoricDAO::addGame($_SESSION["username"], $_SESSION["opponent"], $winner);
                    } catch (Throwable $e) {
                        // Ne bloque pas la fin de partie si la BD d'historique est temporairement indisponible
                    }
                    $_SESSION["gameSaved"] = true;
                }
            }
            
            return compact("result");
        }
    }