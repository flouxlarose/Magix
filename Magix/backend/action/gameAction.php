<?php
    require_once("action/CommonAction.php");

    class gameAction extends CommonAction {

        public function __construct() {
            parent::__construct(CommonAction::$VISIBILITY_PUBLIC);
        }

        protected function executeAction() {
            $result = null;
            
            if(!empty($_SESSION["key"]) && !empty($_POST["type"])) {
                $data = [];
                $data["key"] = $_SESSION["key"];
                $data["type"] = $_POST["type"];
                
                // pour PLAY et ATTACK
                if(isset($_POST["uid"])){
                    $data["uid"] = $_POST["uid"];
                }
                // pour ATTACK
                if(isset($_POST["targetuid"])){
                    $data["targetuid"] = $_POST["targetuid"];
                }


                $result = parent::callAPI("games/action", $data);
            }

            return compact("result");
        }
    }